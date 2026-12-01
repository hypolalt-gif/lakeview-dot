require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors()); 
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json());

// ═══════════════════════════════════════════════
// LOAD ROUTES
// ═══════════════════════════════════════════════
const authRoutes = require('./routes/auth');
const announcementRoutes = require('./routes/announcements');
const roleRoutes = require('./routes/roles');
const complaintRoutes = require('./routes/complaints');
const roadworkRoutes = require('./routes/roadwork');
const shiftRoutes = require('./routes/shifts');
const loaRoutes = require('./routes/loa'); // <--- NEW LOA ROUTE

// ═══════════════════════════════════════════════
// APPLY ROUTES
// ═══════════════════════════════════════════════
app.use('/api/auth', authRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/roadwork', roadworkRoutes);
app.use('/api/shifts', shiftRoutes);
app.use('/api/loa', loaRoutes); // <--- NEW LOA ROUTE

// Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Start Server
app.listen(PORT, () => {
  console.log(`✅ Server running on http://localhost:${PORT}`);
});