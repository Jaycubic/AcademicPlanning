// AdminInfo.js
const { User } = require('./models');
const nodemailer = require('nodemailer');
require('dotenv').config();

// Nodemailer transporter setup (Matching authController.js)
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false, // true for 465, false for other ports
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const sendNotificationEmail = async (user) => {
  const emailHtml = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #ddd; padding: 20px; border-radius: 10px;">
      <h2 style="color: #1e3a8a; text-align: center;">Official URL Change Notification</h2>
      <p>Dear ${user.username},</p>
      <p>We are writing to inform you that the official URL for the <strong>FLAME Program Office (FPO) System</strong> has been updated to provide a more secure and seamless experience.</p>
      
      <div style="background-color: #f0f4f8; border-left: 4px solid #1e3a8a; padding: 15px; margin: 20px 0; text-align: center;">
        <p style="margin: 0; font-size: 1.1em; color: #1e3a8a;">New Official URL:</p>
        <p style="margin: 10px 0; font-size: 1.5em; font-weight: bold;">
          <a href="https://flameprogramoffice.in" style="color: #1e3a8a; text-decoration: none;">https://flameprogramoffice.in</a>
        </p>
      </div>

      <p>Please update your bookmarks and use this new URL for all future access. The previous URLs with port numbers (e.g., :3030 or :5050) are no longer required for external access.</p>
      
      <p><strong>What you need to do:</strong></p>
      <ul>
        <li>Use <a href="https://flameprogramoffice.in" style="color: #1e3a8a;">https://flameprogramoffice.in</a> for all future access.</li>
        <li>Update any saved shortcuts or browser bookmarks.</li>
        <li>Your login credentials remain exactly the same.</li>
      </ul>

      <p>If you encounter any issues accessing the new URL, please reach out to the FPO team.</p>
      
      <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;">
      
      <p style="font-size: 0.85em; color: #64748b; text-align: center;">
        This is an automated notification from the FLAME Program Office System.<br>
        &copy; ${new Date().getFullYear()} FLAME University.
      </p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: `"FLAME Program Office Admin" <${process.env.EMAIL_USER}>`,
      to: user.email,
      subject: 'IMPORTANT: FLAME Program Office - New Official URL',
      html: emailHtml,
    });
    console.log(`✅ Email sent successfully to: ${user.email}`);
    return true;
  } catch (error) {
    console.error(`❌ Failed to send email to ${user.email}:`, error.message);
    return false;
  }
};

const broadcastURLChange = async () => {
  console.log('🚀 Starting Admin Notification Broadcast...');
  
  try {
    // Fetch all active users from the app.users table
    const users = await User.findAll({
      where: { is_active: true },
      attributes: ['id', 'username', 'email']
    });

    console.log(`Found ${users.length} active users to notify.`);

    if (users.length === 0) {
      console.log('No active users found to notify.');
      return;
    }

    let successCount = 0;
    let failureCount = 0;

    for (const user of users) {
      if (!user.email) {
        console.warn(`⚠️ Skipping user ${user.username} (ID: ${user.id}) - No email address.`);
        failureCount++;
        continue;
      }

      const success = await sendNotificationEmail(user);
      if (success) successCount++;
      else failureCount++;

      // Small delay to prevent SMTP rate limiting (Gmail often limits to ~1 email/sec for bulk)
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    console.log('\n--- Broadcast Summary ---');
    console.log(`Total Active Users: ${users.length}`);
    console.log(`Successfully Sent: ${successCount}`);
    console.log(`Failed/Skipped: ${failureCount}`);
    console.log('------------------------\n');

  } catch (error) {
    console.error('💥 Critical Error during broadcast:', error);
  } finally {
    process.exit(0);
  }
};

// Check if run directly
if (require.main === module) {
  broadcastURLChange();
}
