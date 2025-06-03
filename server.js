const express = require('express');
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
    service: 'archives-backend'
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
  
  // Test Supabase connection after server is ready
  if (supabaseClient.testConnection) {
    const connectionOk = await supabaseClient.testConnection();
    if (connectionOk) {
      console.log('✅ Supabase connection verified');
      // Initialize realtime subscriptions only if connection is OK
      realtimeService.initialize();
    } else {
      console.log('⚠️ Supabase connection failed - some features may not work');
    }
  } else {
    // Fallback - initialize realtime anyway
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
