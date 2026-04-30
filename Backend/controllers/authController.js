const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const axios = require('axios');
const os = require('os');
const supabase = require('../config/supabase');
const { logAudit, logLoginHistory } = require('../utils/logger');
const { sendPasswordOtpEmail, sendUserCredentialEmail } = require('../utils/email');
require('dotenv').config();

const OTP_STORE = new Map();
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 2 * 60 * 1000;

const QR_SESSIONS = new Map();
const QR_SESSION_TTL_MS = 5 * 60 * 1000; // 5 minutes

const generateNumericOtp = () => String(Math.floor(100000 + Math.random() * 900000));
const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');

const getLocalIp = () => {
    const interfaces = os.networkInterfaces();
    let fallbackIp = 'localhost';

    // Priority 1: Check known physical interface names
    const priorityInterfaces = ['Wi-Fi', 'Ethernet', 'wlan0', 'eth0', 'en0'];
    for (const name of priorityInterfaces) {
        if (interfaces[name]) {
            for (const iface of interfaces[name]) {
                if (iface.family === 'IPv4' && !iface.internal) {
                    return iface.address;
                }
            }
        }
    }

    // Priority 2: Any non-internal IPv4 that isn't a known virtual adapter
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                const addr = iface.address;
                // Ignore VirtualBox (192.168.56.x), VMware, and APIPA (169.254.x.x)
                if (addr.startsWith('192.168.56.') || addr.startsWith('169.254.')) {
                    fallbackIp = addr;
                    continue;
                }
                return addr;
            }
        }
    }
    return fallbackIp;
};

const normalizeDepartmentForRole = (role, department) => {
    const normalizedRole = String(role || '').trim().toLowerCase().replace(/_/g, ' ');
    const normalizedDepartment = String(department || '').trim();

    if (normalizedRole === 'admin') {
        return 'Administration';
    }

    if (normalizedRole === 'store manager' || normalizedRole === 'stock manager') {
        return 'Store';
    }

    if (normalizedDepartment.toLowerCase() === 'administation') {
        return 'Administration';
    }

    return normalizedDepartment;
};

exports.register = async (req, res) => {
    const { name, username, email, password, role, status, department, profileImage } = req.body;

    // Enforce profile image for new users
    if (!profileImage) {
        return res.status(400).json({ error: 'Profile image is required for new users.' });
    }

    // AI Human Verification
    try {
        const aiUrl = process.env.AI_SERVICE_URL || 'http://localhost:8000';
        const aiRes = await axios.post(`${aiUrl}/check-human`, { image: profileImage }, { timeout: 3000 });
        if (aiRes.data && aiRes.data.is_human === false) {
            return res.status(400).json({ error: 'Faces not detected correctly. Please upload a clear face-forward photo.' });
        }
    } catch (aiErr) {
        console.error('AI Human Check skipped (Service unavailable):', aiErr.message);
        // We log it, but allow the user to proceed because they DID upload an image as required.
        // This ensures the system works even if the optional AI component is down.
    }

    const normalizedDepartment = normalizeDepartmentForRole(role, department);

    try {
        // 1. Check if user exists
        const { data: existingUsers, error: existingUsersError } = await supabase
            .from('users')
            .select('username,email')
            .or(`username.eq.${username},email.eq.${email}`);

        if (existingUsersError) throw existingUsersError;

        if (Array.isArray(existingUsers) && existingUsers.length > 0) {
            const usernameExists = existingUsers.some((u) => (u.username || '').toLowerCase() === String(username).toLowerCase());
            const emailExists = existingUsers.some((u) => (u.email || '').toLowerCase() === String(email).toLowerCase());

            const errors = [];
            if (usernameExists) errors.push({ path: 'username', msg: 'Username already exists' });
            if (emailExists) errors.push({ path: 'email', msg: 'Email already exists' });

            return res.status(400).json({
                errors,
                error: 'Username or Email already exists.'
            });
        }

        // 2. Hash Password
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        // 3. Insert User
        const { data: newUser, error } = await supabase
            .from('users')
            .insert([
                { 
                    name, 
                    username, 
                    email, 
                    password_hash: passwordHash, 
                    profile_image_url: profileImage || null, 
                    role, 
                    status: status || 'Active', 
                    department: normalizedDepartment 
                }
            ])
            .select()
            .single();

        if (error) {
            if (error.code === '23505') {
                const errors = [];
                if ((error.message || '').includes('users_username_key')) errors.push({ path: 'username', msg: 'Username already exists' });
                if ((error.message || '').includes('users_email_key')) errors.push({ path: 'email', msg: 'Email already exists' });

                return res.status(400).json({
                    errors,
                    error: 'Username or Email already exists.'
                });
            }
            throw error;
        }

        let credentialsEmailSent = false;
        try {
            await sendUserCredentialEmail({
                to: email,
                name: name || username || 'User',
                username,
                password,
                department: normalizedDepartment,
                role
            });
            credentialsEmailSent = true;
        } catch (mailError) {
            console.error('User credentials email send failed:', mailError?.message || mailError);
        }

        // 4. Log Audit
        await logAudit(newUser.id, 'CREATE', `New user registered: ${username}`, req.user.id);

        res.status(201).json({
            message: credentialsEmailSent
                ? 'User registered successfully and credentials email sent.'
                : 'User registered successfully. Credentials email could not be sent.',
            credentialsEmailSent,
            user: { id: newUser.id, username: newUser.username }
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.login = async (req, res) => {
    const { username, password } = req.body;
    const ipAddress = req.ip;

    try {
        // 1. Get User
        const { data: user, error } = await supabase
            .from('users')
            .select('*')
            .eq('username', username)
            .single();

        if (!user) {
            // Username not found: generic error for both fields
            return res.status(401).json({ error: 'invalidCredentials', message: 'Invalid credentials. Please check username and password again.' });
        }

        // 2. Check Status
        if (user.status === 'Inactive') {
            return res.status(403).json({ error: 'Account is inactive.' });
        }
        if (user.status === 'Locked') {
            return res.status(403).json({ error: 'Account is locked. Contact Admin.' });
        }

        // 3. Verify Password
        const validPassword = await bcrypt.compare(password, user.password_hash);
        if (!validPassword) {
            await logLoginHistory(user.id, ipAddress, 'Failed');
            // Password is wrong, username is correct
            return res.status(401).json({ error: 'passwordIncorrect', message: 'Password is incorrect' });
        }

        // 4. Generate Token
        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role, department: user.department },
            process.env.JWT_SECRET,
            { expiresIn: '8h' }
        );

        // 5. Log Success
        await logLoginHistory(user.id, ipAddress, 'Success');
        await logAudit(user.id, 'LOGIN', 'User logged in', user.id);

        res.json({
            token,
            user: {
                id: user.id,
                name: user.name,
                username: user.username,
                email: user.email,
                role: user.role,
                department: user.department,
                status: user.status,
                profileImage: user.profile_image_url || null
            }
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.checkHumanProxy = async (req, res) => {
    const { image } = req.body;
    if (!image) return res.status(400).json({ error: 'Image is required' });

    try {
        const aiUrl = process.env.AI_SERVICE_URL || 'http://localhost:8000';
        const aiRes = await axios.post(`${aiUrl}/check-human`, { image });
        return res.json(aiRes.data);
    } catch (error) {
        console.error('AI Check Human failed:', error.message);
        return res.status(503).json({ error: 'Human verification service unavailable' });
    }
};

exports.faceLogin = async (req, res) => {
    const { username, liveImage } = req.body;
    const ipAddress = req.ip;

    if (!username || !liveImage) {
        return res.status(400).json({ error: 'Username and live image are required.' });
    }

    try {
        // 1. Get User
        const { data: user, error } = await supabase
            .from('users')
            .select('*')
            .eq('username', username)
            .single();

        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }

        if (!user.profile_image_url) {
            return res.status(400).json({ error: 'No profile image found for this user. Please use password login.' });
        }

        // 2. Check Status
        if (user.status === 'Inactive') {
            return res.status(403).json({ error: 'Account is inactive.' });
        }
        if (user.status === 'Locked') {
            return res.status(403).json({ error: 'Account is locked. Contact Admin.' });
        }

        // 3. AI Face Verification
        try {
            const aiUrl = process.env.AI_SERVICE_URL || 'http://localhost:8000';
            const aiRes = await axios.post(`${aiUrl}/verify-face`, {
                live_image: liveImage,
                stored_image: user.profile_image_url
            });

            if (!aiRes.data.match) {
                await logLoginHistory(user.id, ipAddress, 'Failed (Face ID)');
                return res.status(401).json({ error: aiRes.data.error || 'Face ID match failed' });
            }
        } catch (aiErr) {
            console.error('AI Face Verification failed:', aiErr.message);
            return res.status(503).json({ error: 'Face ID service unavailable. Please use password login.' });
        }

        // 4. Generate Token
        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role, department: user.department },
            process.env.JWT_SECRET,
            { expiresIn: '8h' }
        );

        // 5. Log Success
        await logLoginHistory(user.id, ipAddress, 'Success (Face ID)');
        await logAudit(user.id, 'LOGIN', 'User logged in via Face ID', user.id);

        res.json({
            token,
            user: {
                id: user.id,
                name: user.name,
                username: user.username,
                email: user.email,
                role: user.role,
                department: user.department,
                status: user.status,
                profileImage: user.profile_image_url || null
            }
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.requestChangePasswordOtp = async (req, res) => {
    const userId = req.user.id;

    try {
        const { data: user, error } = await supabase
            .from('users')
            .select('*')
            .eq('id', userId)
            .single();

        if (error || !user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const userEmail = String(user.email || '').trim();
        const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail);
        if (!isValidEmail) {
            return res.status(400).json({
                error: 'No valid email is linked to your account. Please contact admin.'
            });
        }

        const now = Date.now();
        const existing = OTP_STORE.get(userId);
        if (existing && now < existing.resendAllowedAt) {
            const retryAfterSeconds = Math.ceil((existing.resendAllowedAt - now) / 1000);
            return res.status(429).json({
                error: 'OTP already sent. Please wait before requesting again.',
                retryAfterSeconds
            });
        }

        const otp = generateNumericOtp();

        try {
            await sendPasswordOtpEmail({
                to: userEmail,
                name: user.name || user.username || 'User',
                otp,
                expiresInMinutes: Math.floor(OTP_TTL_MS / 60000)
            });
        } catch (mailError) {
            console.error('OTP email send failed:', mailError?.message || mailError);
            return res.status(500).json({
                error: 'Unable to send OTP right now. Please contact admin.'
            });
        }

        OTP_STORE.set(userId, {
            otpHash: hashOtp(otp),
            expiresAt: now + OTP_TTL_MS,
            resendAllowedAt: now + OTP_RESEND_COOLDOWN_MS,
            attempts: 0
        });

        return res.json({
            message: 'OTP sent to your email',
            resendAfterSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000)
        });
    } catch (error) {
        return res.status(500).json({ error: 'Unable to send OTP right now. Please contact admin.' });
    }
};

exports.changePassword = async (req, res) => {
    const { otp, newPassword } = req.body;
    const userId = req.user.id;

    try {
        const { data: user, error } = await supabase
            .from('users')
            .select('*')
            .eq('id', userId)
            .single();

        if (error || !user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const otpEntry = OTP_STORE.get(userId);
        if (!otpEntry) {
            return res.status(400).json({ error: 'OTP not requested. Please request a new OTP.' });
        }

        const now = Date.now();
        if (now > otpEntry.expiresAt) {
            OTP_STORE.delete(userId);
            return res.status(400).json({ error: 'OTP has expired. Please request a new OTP.' });
        }

        if (otpEntry.attempts >= 5) {
            OTP_STORE.delete(userId);
            return res.status(400).json({ error: 'Too many invalid OTP attempts. Request a new OTP.' });
        }

        if (hashOtp(otp) !== otpEntry.otpHash) {
            otpEntry.attempts += 1;
            OTP_STORE.set(userId, otpEntry);
            return res.status(400).json({ error: 'Invalid OTP' });
        }

        OTP_STORE.delete(userId);

        const salt = await bcrypt.genSalt(10);
        
        // Prevent reusing current password
        const isSamePassword = await bcrypt.compare(newPassword, user.password_hash);
        if (isSamePassword) {
            return res.status(400).json({ 
                error: 'New password cannot be the same as your current password.',
                errors: [{ path: 'newPassword', msg: 'New password cannot be the same as your current password.' }]
            });
        }

        const passwordHash = await bcrypt.hash(newPassword, salt);

        const { error: updateError } = await supabase
            .from('users')
            .update({ password_hash: passwordHash })
            .eq('id', userId);

        if (updateError) throw updateError;

        await logAudit(userId, 'PASSWORD_CHANGE', 'User changed their own password', userId);

        return res.json({ message: 'Password updated successfully' });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

exports.validateNewPassword = async (req, res) => {
    const { newPassword } = req.body;
    const userId = req.user.id;

    try {
        const { data: user, error } = await supabase
            .from('users')
            .select('password_hash')
            .eq('id', userId)
            .single();

        if (error || !user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const isSamePassword = await bcrypt.compare(newPassword, user.password_hash);
        if (isSamePassword) {
            return res.status(400).json({
                error: 'New password cannot be the same as your current password.',
                errors: [{ path: 'newPassword', msg: 'New password cannot be the same as your current password.' }]
            });
        }

        return res.json({ message: 'Password is valid for update' });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

exports.generateQrSession = async (req, res) => {
    const { username } = req.body;
    if (!username) return res.status(400).json({ error: 'Username is required' });

    try {
        const sessionId = crypto.randomBytes(32).toString('hex');
        const expiresAt = Date.now() + QR_SESSION_TTL_MS;

        QR_SESSIONS.set(sessionId, {
            username,
            status: 'Pending',
            expiresAt,
            token: null,
            user: null
        });

        res.json({ 
            sessionId, 
            expiresIn: QR_SESSION_TTL_MS,
            localIp: getLocalIp()
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.checkQrSession = async (req, res) => {
    const { sessionId } = req.params;
    const session = QR_SESSIONS.get(sessionId);

    if (!session) return res.status(404).json({ error: 'Session not found' });
    if (Date.now() > session.expiresAt) {
        QR_SESSIONS.delete(sessionId);
        return res.status(410).json({ error: 'Session expired' });
    }

    if (session.status === 'Verified') {
        const response = {
            status: 'Verified',
            token: session.token,
            user: session.user
        };
        // Once consumed, we could delete it, but maybe keep for a few seconds?
        // Let's delete after successful check to prevent re-use.
        QR_SESSIONS.delete(sessionId);
        return res.json(response);
    }

    res.json({ status: 'Pending' });
};

exports.verifyQrSession = async (req, res) => {
    const { sessionId, liveImage } = req.body;
    const ipAddress = req.ip;

    if (!sessionId || !liveImage) {
        return res.status(400).json({ error: 'Session ID and live image are required.' });
    }

    const session = QR_SESSIONS.get(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    if (Date.now() > session.expiresAt) {
        QR_SESSIONS.delete(sessionId);
        return res.status(410).json({ error: 'Session expired' });
    }

    try {
        // 1. Get User
        const { data: user, error } = await supabase
            .from('users')
            .select('*')
            .eq('username', session.username)
            .single();

        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }

        // 2. AI Face Verification
        const aiUrl = process.env.AI_SERVICE_URL || 'http://localhost:8000';
        const aiRes = await axios.post(`${aiUrl}/verify-face`, {
            live_image: liveImage,
            stored_image: user.profile_image_url
        });

        if (!aiRes.data.match) {
            return res.status(401).json({ error: 'Face ID match failed' });
        }

        // 3. Success - Generate Token
        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role, department: user.department },
            process.env.JWT_SECRET,
            { expiresIn: '8h' }
        );

        // 4. Update Session
        session.status = 'Verified';
        session.token = token;
        session.user = {
            id: user.id,
            name: user.name,
            username: user.username,
            email: user.email,
            role: user.role,
            department: user.department,
            status: user.status,
            profileImage: user.profile_image_url || null
        };
        QR_SESSIONS.set(sessionId, session);

        // 5. Audit logs
        await logLoginHistory(user.id, ipAddress, 'Success (QR Face ID)');
        await logAudit(user.id, 'LOGIN', 'User logged in via QR Face ID', user.id);

        res.json({ message: 'Verification successful' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
