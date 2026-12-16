const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
require('dotenv').config();

const supabaseClient = require('./config/supabase');
const archiveRoutes = require('./routes/archives');
const realtimeService = require('./services/realtime');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(helmet());
app.use(cors({
  origin: process.env.NODE_ENV === 'production' 
    ? [
        'https://yourdomain.com',
        'https://myarchives-frontend.vercel.app',
        'https://myarchives-frontend.netlify.app',
        // Allow all Vercel deployment URLs
        /^https:\/\/.*\.vercel\.app$/,
        // Allow all Netlify deployment URLs
        /^https:\/\/.*\.netlify\.app$/,
        // Development URLs
        'http://localhost:8080',
        'http://127.0.0.1:8080',
        'http://localhost:3000',
        'http://127.0.0.1:3000'
      ]
    : [
        'http://localhost:8080', 
        'http://127.0.0.1:8080',
        'http://localhost:3000',
        'http://127.0.0.1:3000'
      ],
  credentials: true
}));
app.use(morgan('combined'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/api/archives', archiveRoutes);

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    service: 'archives-backend',
    demo: process.env.ARCHIVE_DEMO === 'true'
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(500).json({ 
    error: 'Internal server error',
    timestamp: new Date().toISOString()
  });
});

// Optional production single-process frontend serving
const frontendDist = process.env.FRONTEND_DIST;
if (frontendDist && fs.existsSync(path.join(frontendDist, 'index.html'))) {
  app.use(express.static(frontendDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path === '/health') return next();
    return res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ 
    error: 'Route not found',
    path: req.originalUrl,
    timestamp: new Date().toISOString()
  });
});

// Start server
const server = app.listen(PORT, async () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🕒 Started at: ${new Date().toISOString()}`);
  
  if (process.env.ARCHIVE_DEMO === 'true') {
    console.log('🧪 ARCHIVE_DEMO enabled: using explicit in-memory demo records');
  } else if (supabaseClient.testConnection) {
    const connectionOk = await supabaseClient.testConnection();
    if (connectionOk) {
      console.log('✅ Supabase connection verified');
      realtimeService.initialize();
    } else {
      console.log('⚠️ Supabase connection failed - some features may not work');
    }
  } else {
    realtimeService.initialize();
  }
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('📊 SIGTERM received, shutting down gracefully');
  server.close(() => {
    console.log('📊 Process terminated');
  });
});

module.exports = app;
