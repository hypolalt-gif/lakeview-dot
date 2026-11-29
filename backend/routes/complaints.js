const express = require('express');
const db = require('../database');
const axios = require('axios');
const router = express.Router();

router.post('/', async (req, res) => {
  console.log('📥 Received complaint payload:', req.body);
  
  const { name, category, subject, description } = req.body;
  const complaintId = `L9K-${Date.now().toString().slice(-6)}`;

  try {
    const stmt = db.prepare(`
      INSERT INTO complaints (complaint_id, complainant_name, category, description, status)
      VALUES (?, ?, ?, ?, 'Submitted')
    `);
    
    const fullDescription = `Subject: ${subject}\n\n${description}`;
    stmt.run(complaintId, name || 'Anonymous', category, fullDescription);

    try {
      await axios.post('http://localhost:3002/send-oos-report', {
        complaintId,
        name: name || 'Anonymous',
        category,
        subject,
        description
      });
      console.log('✅ Sent to bot for OOS forum post');
    } catch (botErr) {
      console.error('⚠️ Bot could not post to OOS:', botErr.message);
    }

    res.json({ success: true, complaintId });
  } catch (err) {
    console.error('❌ Complaint submission error:', err); 
    res.status(500).json({ error: 'Failed to submit complaint.' });
  }
});

module.exports = router;