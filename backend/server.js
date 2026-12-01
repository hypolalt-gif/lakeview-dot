require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors()); 
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json());

// Routes
const authRoutes = require('./routes/auth');
const announcementRoutes = require('./routes/announcements');
const roleRoutes = require('./routes/roles');
const complaintRoutes = require('./routes/complaints');
const roadworkRoutes = require('./routes/roadwork');
const shiftRoutes = require('./routes/shifts');
const loaRoutes = require('./routes/loa');

app.use('/api/auth', authRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/roadwork', roadworkRoutes);
app.use('/api/shifts', shiftRoutes);
app.use('/api/loa', loaRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(PORT, () => {
  console.log(`✅ Server running on http://localhost:${PORT}`);
});