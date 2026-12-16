const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase');
const demoArchives = require('../services/demo-archives');

const DEMO_MODE = process.env.ARCHIVE_DEMO === 'true';

function validationError(res, message) {
  return res.status(400).json({
    success: false,
    error: message,
    timestamp: new Date().toISOString()
  });
}

function validateArchivePayload(body) {
  const { number, metadata } = body;
  if (number === undefined || number === null || number === '') {
    return { error: 'Number is required' };
  }
  const parsedNumber = Number(number);
  if (!Number.isFinite(parsedNumber)) {
    return { error: 'Number must be a finite numeric value' };
  }
  if (metadata !== undefined && (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata))) {
    return { error: 'Metadata must be an object when provided' };
  }
  if (metadata?.battery_level !== undefined) {
    const battery = Number(metadata.battery_level);
    if (!Number.isFinite(battery) || battery < 0 || battery > 100) {
      return { error: 'battery_level must be between 0 and 100' };
    }
  }
  return { number: parsedNumber };
}

function serverError(res, action, error) {
  console.error(`Server error while trying to ${action}:`, error);
  return res.status(500).json({
    success: false,
    error: `Failed to ${action}`,
    timestamp: new Date().toISOString()
  });
}

function notFound(res) {
  return res.status(404).json({
    success: false,
    error: 'Archive entry not found',
    timestamp: new Date().toISOString()
  });
}

// GET /api/archives - Get all archive entries
router.get('/', async (req, res) => {
  try {
    if (DEMO_MODE) {
      const data = demoArchives.list();
      return res.json({ success: true, data, count: data.length, demo: true, timestamp: new Date().toISOString() });
    }

    const { data, error } = await supabase
      .from('archives')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching archives:', error);
      return res.status(400).json({ success: false, error: error.message });
    }

    return res.json({
      success: true,
      data: data || [],
      count: data?.length || 0,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    return serverError(res, 'fetch archives', error);
  }
});

// GET /api/archives/:id - Get specific archive entry
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (DEMO_MODE) {
      const data = demoArchives.get(id);
      if (!data) return notFound(res);
      return res.json({ success: true, data, demo: true, timestamp: new Date().toISOString() });
    }

    const { data, error } = await supabase
      .from('archives')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      console.error('Error fetching archive:', error);
      return res.status(400).json({ success: false, error: error.message });
    }
    if (!data) return notFound(res);

    return res.json({ success: true, data, timestamp: new Date().toISOString() });
  } catch (error) {
    return serverError(res, 'fetch archive', error);
  }
});

// POST /api/archives - Create new archive entry
router.post('/', async (req, res) => {
  try {
    const validation = validateArchivePayload(req.body);
    if (validation.error) return validationError(res, validation.error);

    const { timestamp, metadata } = req.body;
    const archiveData = {
      number: validation.number,
      timestamp: timestamp || new Date().toISOString(),
      metadata: metadata || {},
      created_at: new Date().toISOString()
    };

    if (DEMO_MODE) {
      const data = demoArchives.create(archiveData);
      return res.status(201).json({
        success: true,
        data,
        message: 'Archive entry created successfully',
        demo: true,
        timestamp: new Date().toISOString()
      });
    }

    const { data, error } = await supabase
      .from('archives')
      .insert([archiveData])
      .select()
      .single();

    if (error) {
      console.error('Error creating archive:', error);
      return res.status(400).json({ success: false, error: error.message, timestamp: new Date().toISOString() });
    }

    return res.status(201).json({
      success: true,
      data,
      message: 'Archive entry created successfully',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    return serverError(res, 'create archive entry', error);
  }
});

// PUT /api/archives/:id - Update archive entry
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { number, timestamp, metadata } = req.body;
    const updateData = { updated_at: new Date().toISOString() };

    if (number !== undefined && number !== null) {
      const parsedNumber = Number(number);
      if (!Number.isFinite(parsedNumber)) return validationError(res, 'Number must be a finite numeric value');
      updateData.number = parsedNumber;
    }
    if (timestamp) updateData.timestamp = timestamp;
    if (metadata) {
      if (typeof metadata !== 'object' || Array.isArray(metadata)) return validationError(res, 'Metadata must be an object when provided');
      updateData.metadata = metadata;
    }

    if (DEMO_MODE) {
      const data = demoArchives.update(id, updateData);
      if (!data) return notFound(res);
      return res.json({ success: true, data, message: 'Archive entry updated successfully', demo: true, timestamp: new Date().toISOString() });
    }

    const { data, error } = await supabase
      .from('archives')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('Error updating archive:', error);
      return res.status(400).json({ success: false, error: error.message, timestamp: new Date().toISOString() });
    }
    if (!data) return notFound(res);

    return res.json({ success: true, data, message: 'Archive entry updated successfully', timestamp: new Date().toISOString() });
  } catch (error) {
    return serverError(res, 'update archive entry', error);
  }
});

// DELETE /api/archives/:id - Delete archive entry
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (DEMO_MODE) {
      const data = demoArchives.remove(id);
      if (!data) return notFound(res);
      return res.json({ success: true, data, message: 'Archive entry deleted successfully', demo: true, timestamp: new Date().toISOString() });
    }

    const { data, error } = await supabase
      .from('archives')
      .delete()
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('Error deleting archive:', error);
      return res.status(400).json({ success: false, error: error.message, timestamp: new Date().toISOString() });
    }
    if (!data) return notFound(res);

    return res.json({ success: true, data, message: 'Archive entry deleted successfully', timestamp: new Date().toISOString() });
  } catch (error) {
    return serverError(res, 'delete archive entry', error);
  }
});

module.exports = router;
