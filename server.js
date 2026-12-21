const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
require('dotenv').config();

const supabaseClient = require('./config/supabase');
const archiveRoutes = require('./routes/archives');
const realtimeService = require('./services/realtime');
const openapi = require('./openapi.json');
const { errorResponse } = require('./utils/security');

const app = express();
const PORT = process.env.PORT || 3000;
const JSON_BODY_LIMIT = '100kb';

function configuredCorsOrigins() {
  if (process.env.ALLOWED_ORIGINS) {
    return process.env.ALLOWED_ORIGINS
      .split(',')
      .map(origin => origin.trim())
      .filter(Boolean);
  }

  if (process.env.NODE_ENV === 'production') {
    return [
      'https://myarchives.appwrite.network',
      'https://myarchives-frontend.vercel.app',
      'https://myarchives-frontend.netlify.app'
    ];
  }

  return [
    'http://localhost:8080',
    'http://127.0.0.1:8080',
    'http://localhost:3000',
    'http://127.0.0.1:3000'
  ];
}

app.set('trust proxy', 1);

// Middleware
app.use(helmet());
app.use((req, res, next) => {
  const incomingId = req.get('x-request-id');
  req.requestId = incomingId && incomingId.length <= 120 ? incomingId : crypto.randomUUID();
  res.set('x-request-id', req.requestId);
  next();
});
app.use(cors({
  origin: configuredCorsOrigins(),
  credentials: true
}));
app.use(morgan('combined'));
app.use(express.json({ limit: JSON_BODY_LIMIT }));
app.use(express.urlencoded({ extended: true, limit: JSON_BODY_LIMIT }));

// Machine-readable API contract
app.get('/api/openapi.json', (req, res) => {
  res.json(openapi);
});

// Routes
app.use('/api/archives', archiveRoutes);

// Health check endpoint
app.get('/health', (req, res) => {
  const buildCommit = process.env.BUILD_COMMIT || process.env.RENDER_GIT_COMMIT || undefined;
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    service: 'archives-backend',
    demo: process.env.ARCHIVE_DEMO === 'true',
    ...(buildCommit ? { build_commit: buildCommit } : {})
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
  errorResponse(res, 404, 'Route not found', { path: req.originalUrl });
});

// Error handling middleware
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return errorResponse(res, 400, 'Malformed JSON request body');
  }
  if (err?.type === 'entity.too.large') {
    return errorResponse(res, 413, `Request body exceeds the ${JSON_BODY_LIMIT} limit`);
  }

  console.error('Error:', err);
  return errorResponse(res, 500, 'Internal server error');
});

// Start server
const server = app.listen(PORT, async () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🕒 Started at: ${new Date().toISOString()}`);

  if (process.env.ARCHIVE_DEMO === 'true') {
    console.log('🧪 ARCHIVE_DEMO enabled: using explicit deterministic in-memory demo records');
  } else if (process.env.NODE_ENV === 'production' && !process.env.ARCHIVE_API_KEY) {
    console.log('⚠️ ARCHIVE_API_KEY is not configured; production mutations are publicly callable if the service is public; set ARCHIVE_API_KEY or protect the service at the edge');
  }

  if (process.env.ARCHIVE_DEMO !== 'true') {
    if (supabaseClient.testConnection) {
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
