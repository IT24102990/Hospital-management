const bcrypt = require('bcrypt');
const supabase = require('./config/supabase');
require('dotenv').config();

const createAdmin = async () => {
    const username = 'admin';
    const password = 'Admin123';
    const email = 'admin@hospital.com';
    const name = 'System Admin';
    const role = 'Admin';
    const department = 'Administration';

    console.log(`Attempting to create admin user: ${username}`);

    try {
        // 1. Hash Password
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        // 2. Insert User
        const { data, error } = await supabase
            .from('users')
            .upsert([
                {
                    username,
                    email,
                    name,
                    password_hash: passwordHash,
                    role,
                    department,
                    status: 'Active'
                }
            ], { onConflict: 'username' })
            .select();

        if (error) {
            console.error('Error creating admin:', error.message);
            return;
        }

        console.log('✅ Admin user created/updated successfully!');
        console.log('Credentials:');
        console.log(`- Username: ${username}`);
        console.log(`- Password: ${password}`);

    } catch (err) {
        console.error('Exception:', err.message);
    }
};

createAdmin();
