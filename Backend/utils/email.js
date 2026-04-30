const nodemailer = require('nodemailer');

const createTransporter = () => {
    return nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'smtp.gmail.com',
        port: parseInt(process.env.SMTP_PORT || '587'),
        secure: process.env.SMTP_SECURE === 'true', // true for 465, false for other ports
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
        },
    });
};

/**
 * Build a full HTML purchase order email.
 */
const buildPOEmailHTML = (po) => {
    const items = po.purchase_order_items || [];
    const purchaseDate = po.purchase_date
        ? new Date(po.purchase_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
        : 'Not specified';
    const total = parseFloat(po.total_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const itemRows = items.map((item, idx) => {
        const unitPrice = parseFloat(item.unit_price || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const totalCost = parseFloat(item.total_cost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const validUntil = item.validity_date
            ? new Date(item.validity_date).toLocaleDateString('en-GB')
            : 'N/A';
        return `
        <tr style="border-bottom: 1px solid #e5e7eb;">
            <td style="padding: 10px 12px; text-align: center; color: #6b7280; font-size: 13px;">${idx + 1}</td>
            <td style="padding: 10px 12px; font-weight: 600; font-size: 14px;">${item.item_name}</td>
            <td style="padding: 10px 12px; text-align: center; font-weight: 600;">${item.quantity}</td>
            <td style="padding: 10px 12px; text-align: right;">Rs. ${unitPrice}</td>
            <td style="padding: 10px 12px; text-align: right; font-weight: 700;">Rs. ${totalCost}</td>
            <td style="padding: 10px 12px; text-align: center; font-size: 13px; color: #6b7280;">${validUntil}</td>
            <td style="padding: 10px 12px; font-size: 13px; color: #6b7280;">${item.remarks || '—'}</td>
        </tr>`;
    }).join('');

    const specialNoteBlock = po.special_note ? `
        <div style="margin: 24px 0; padding: 16px 20px; background-color: #fefce8; border-left: 4px solid #f59e0b; border-radius: 4px;">
            <p style="margin: 0; font-size: 13px; font-weight: 700; color: #92400e; margin-bottom: 4px;">SPECIAL NOTE</p>
            <p style="margin: 0; font-size: 14px; color: #78350f; font-style: italic;">"${po.special_note}"</p>
        </div>` : '';

    return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
    <div style="max-width: 800px; margin: 32px auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">

        <!-- Header -->
        <div style="background: linear-gradient(135deg, #1e40af 0%, #3b82f6 100%); padding: 32px 40px; color: #ffffff;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                <div>
                    <p style="margin: 0 0 4px 0; font-size: 12px; letter-spacing: 2px; text-transform: uppercase; opacity: 0.8;">Hospital Inventory System</p>
                    <h1 style="margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px;">Purchase Order</h1>
                    <p style="margin: 8px 0 0 0; font-size: 20px; font-weight: 600; opacity: 0.9;">${po.po_number}</p>
                </div>
                <div style="text-align: right;">
                    <span style="display: inline-block; padding: 6px 16px; background-color: rgba(255,255,255,0.2); border-radius: 999px; font-size: 13px; font-weight: 700; letter-spacing: 1px;">${po.status.toUpperCase()}</span>
                    <p style="margin: 8px 0 0 0; font-size: 13px; opacity: 0.8;">Date: ${purchaseDate}</p>
                </div>
            </div>
        </div>

        <!-- Supplier Info -->
        <div style="padding: 24px 40px; background-color: #f8fafc; border-bottom: 1px solid #e5e7eb;">
            <table style="width: 100%; border-collapse: collapse;">
                <tr>
                    <td style="width: 50%; vertical-align: top;">
                        <p style="margin: 0 0 4px 0; font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 1px;">Supplier</p>
                        <p style="margin: 0; font-size: 16px; font-weight: 700; color: #111827;">${po.supplier_name}</p>
                        <p style="margin: 4px 0 0 0; font-size: 14px; color: #3b82f6;">${po.supplier_email}</p>
                    </td>
                    <td style="width: 50%; vertical-align: top; text-align: right;">
                        <p style="margin: 0 0 4px 0; font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 1px;">Total Amount</p>
                        <p style="margin: 0; font-size: 24px; font-weight: 800; color: #111827;">Rs. ${total}</p>
                        <p style="margin: 4px 0 0 0; font-size: 13px; color: #6b7280;">${items.length} item${items.length !== 1 ? 's' : ''}</p>
                    </td>
                </tr>
            </table>
        </div>

        <!-- Body -->
        <div style="padding: 24px 40px 32px 40px;">
            <p style="margin: 0 0 16px 0; font-size: 14px; color: #374151;">
                Dear <strong>${po.supplier_name}</strong>, please find below the details of Purchase Order <strong>${po.po_number}</strong>. Kindly review and confirm receipt.
            </p>

            ${specialNoteBlock}

            <!-- Items Table -->
            <table style="width: 100%; border-collapse: collapse; margin-top: 8px; border-radius: 8px; overflow: hidden; border: 1px solid #e5e7eb;">
                <thead>
                    <tr style="background-color: #1e40af; color: #ffffff;">
                        <th style="padding: 12px; text-align: center; font-size: 12px; font-weight: 700; letter-spacing: 0.5px;">#</th>
                        <th style="padding: 12px; text-align: left; font-size: 12px; font-weight: 700; letter-spacing: 0.5px;">ITEM NAME</th>
                        <th style="padding: 12px; text-align: center; font-size: 12px; font-weight: 700; letter-spacing: 0.5px;">QTY</th>
                        <th style="padding: 12px; text-align: right; font-size: 12px; font-weight: 700; letter-spacing: 0.5px;">UNIT PRICE</th>
                        <th style="padding: 12px; text-align: right; font-size: 12px; font-weight: 700; letter-spacing: 0.5px;">TOTAL</th>
                        <th style="padding: 12px; text-align: center; font-size: 12px; font-weight: 700; letter-spacing: 0.5px;">VALID UNTIL</th>
                        <th style="padding: 12px; text-align: left; font-size: 12px; font-weight: 700; letter-spacing: 0.5px;">REMARKS</th>
                    </tr>
                </thead>
                <tbody>
                    ${itemRows}
                </tbody>
                <tfoot>
                    <tr style="background-color: #f8fafc;">
                        <td colspan="4" style="padding: 14px 12px; text-align: right; font-weight: 700; font-size: 14px; color: #374151;">GRAND TOTAL</td>
                        <td style="padding: 14px 12px; text-align: right; font-weight: 800; font-size: 16px; color: #1e40af;">Rs. ${total}</td>
                        <td colspan="2"></td>
                    </tr>
                </tfoot>
            </table>

            <p style="margin: 24px 0 0 0; font-size: 13px; color: #6b7280; line-height: 1.6;">
                This is an automated message from the Hospital Inventory System. Please do not reply to this email directly.<br>
                For any queries regarding this purchase order, please contact the procurement department.
            </p>
        </div>

        <!-- Footer -->
        <div style="padding: 16px 40px; background-color: #f3f4f6; border-top: 1px solid #e5e7eb; text-align: center;">
            <p style="margin: 0; font-size: 12px; color: #9ca3af;">Hospital Inventory Management System &bull; Generated on ${new Date().toLocaleString()}</p>
        </div>
    </div>
</body>
</html>`;
};

/**
 * Send a purchase order email to the supplier.
 */
const sendPurchaseOrderEmail = async (po) => {
    const transporter = createTransporter();
    const html = buildPOEmailHTML(po);

    const info = await transporter.sendMail({
        from: `"Hospital Inventory System" <${process.env.SMTP_USER}>`,
        to: po.supplier_email,
        subject: `Purchase Order ${po.po_number} — ${po.supplier_name}`,
        html,
    });

    return info;
};

const sendPasswordOtpEmail = async ({ to, name, otp, expiresInMinutes = 10 }) => {
    const transporter = createTransporter();

    const html = `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 10px;">
            <h2 style="margin: 0 0 10px; color: #0f172a;">Password Change Verification</h2>
            <p style="color: #334155; margin: 0 0 14px;">Hello ${name},</p>
            <p style="color: #334155; margin: 0 0 16px;">Use the OTP below to verify your password change request.</p>
            <div style="font-size: 30px; letter-spacing: 6px; font-weight: 800; color: #1d4ed8; text-align: center; padding: 14px; border-radius: 8px; background: #eff6ff; border: 1px solid #bfdbfe; margin-bottom: 16px;">${otp}</div>
            <p style="color: #475569; margin: 0 0 6px;">This OTP expires in ${expiresInMinutes} minutes.</p>
            <p style="color: #94a3b8; margin: 0; font-size: 12px;">If you did not request this change, please contact your administrator immediately.</p>
        </div>
    `;

    return transporter.sendMail({
        from: `"Hospital Inventory System" <${process.env.SMTP_USER}>`,
        to,
        subject: 'OTP Verification for Password Change',
        html
    });
};

const sendFutureBudgetReminderEmail = async ({ to, reminderDateText, triggeredBy = 'System Auto Reminder' }) => {
    const transporter = createTransporter();

    const html = `
        <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 22px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px;">
            <h2 style="margin: 0 0 10px; color: #0f172a;">Future Budget Generation Reminder</h2>
            <p style="color: #334155; margin: 0 0 12px;">This is a reminder for the Admin team to generate the monthly Future Budget report.</p>
            <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px;">
                <p style="margin: 0; color: #1e3a8a;"><strong>Reminder Date:</strong> ${reminderDateText}</p>
                <p style="margin: 6px 0 0; color: #1e3a8a;"><strong>Triggered By:</strong> ${triggeredBy}</p>
            </div>
            <p style="color: #475569; margin: 0 0 6px;">Please log in and click <strong>Generate Next 2 Months Budget</strong> in the Future Budget page.</p>
            <p style="color: #94a3b8; margin: 0; font-size: 12px;">Automated message from Hospital Inventory System.</p>
        </div>
    `;

    return transporter.sendMail({
        from: `"Hospital Inventory System" <${process.env.SMTP_USER}>`,
        to,
        subject: 'Reminder: Generate Future Budget',
        html
    });
};

const sendUserCredentialEmail = async ({ to, name, username, password, department, role }) => {
    const transporter = createTransporter();

    const html = `
        <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 22px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px;">
            <h2 style="margin: 0 0 10px; color: #0f172a;">Your Account Details</h2>
            <p style="color: #334155; margin: 0 0 12px;">Hello ${name},</p>
            <p style="color: #334155; margin: 0 0 14px;">Your account details are listed below:</p>

            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px;">
                <p style="margin: 0 0 6px; color: #1e293b;"><strong>Name:</strong> ${name}</p>
                <p style="margin: 0 0 6px; color: #1e293b;"><strong>Username:</strong> ${username}</p>
                <p style="margin: 0 0 6px; color: #1e293b;"><strong>Password:</strong> ${password}</p>
                <p style="margin: 0 0 6px; color: #1e293b;"><strong>Department:</strong> ${department || 'N/A'}</p>
                <p style="margin: 0; color: #1e293b;"><strong>Role:</strong> ${role}</p>
            </div>

            <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 10px 12px;">
                <p style="margin: 0; color: #991b1b; font-size: 13px; font-weight: 700;">Private message: do not share this email with others.</p>
            </div>
        </div>
    `;

    return transporter.sendMail({
        from: `"Hospital Inventory System" <${process.env.SMTP_USER}>`,
        to,
        subject: 'Private Account Credentials',
        html
    });
};

module.exports = { sendPurchaseOrderEmail, sendPasswordOtpEmail, sendFutureBudgetReminderEmail, sendUserCredentialEmail };
