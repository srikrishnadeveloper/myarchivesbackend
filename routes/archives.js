const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase');

// GET /api/archives - Get all archive entries
router.get('/', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('archives')
      .select('*')
      .order('created_at', { ascending: false });    if (error) {
      console.error('Error fetching archives:', {
        message: error.message,
        details: error.details || error.stack?.substring(0, 200) + '...',
        hint: error.hint || '',
        code: error.code || ''
      });
      return res.status(400).json({ error: error.message });
    }

    res.json({
      success: true,
      data: data || [],
      count: data?.length || 0,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Server error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch archives',
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/archives/:id - Get specific archive entry
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    const { data, error } = await supabase
      .from('archives')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      console.error('Error fetching archive:', error);
      return res.status(400).json({ error: error.message });
    }

    if (!data) {
      return res.status(404).json({ 
        success: false,
        error: 'Archive entry not found',
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      data: data,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Server error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch archive',
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/archives - Create new archive entry
router.post('/', async (req, res) => {
  try {
    const { number, timestamp, metadata } = req.body;

    // Validate required fields
    if (number === undefined || number === null) {
      return res.status(400).json({ 
        success: false,
        error: 'Number is required',
        timestamp: new Date().toISOString()
      });
    }

    // Prepare data for insertion
    const archiveData = {
      number: parseFloat(number),
      timestamp: timestamp || new Date().toISOString(),
      metadata: metadata || {},
      created_at: new Date().toISOString()
    };

    const { data, error } = await supabase
      .from('archives')
      .insert([archiveData])
      .select()
      .single();

    if (error) {
      console.error('Error creating archive:', error);
      return res.status(400).json({ 
        success: false,
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }

    console.log('📝 New archive entry created:', data.id);

    res.status(201).json({
      success: true,
      data: data,
      message: 'Archive entry created successfully',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Server error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to create archive entry',
      timestamp: new Date().toISOString()
    });
  }
});

// PUT /api/archives/:id - Update archive entry
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { number, timestamp, metadata } = req.body;

    // Prepare update data
    const updateData = {
      updated_at: new Date().toISOString()
    };

    if (number !== undefined && number !== null) {
      updateData.number = parseFloat(number);
    }
    if (timestamp) {
      updateData.timestamp = timestamp;
    }
    if (metadata) {
      updateData.metadata = metadata;
    }

    const { data, error } = await supabase
      .from('archives')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();    if (error) {
      console.error('Error updating archive:', {
        message: error.message,
        details: error.details || error.stack?.substring(0, 200) + '...',
        hint: error.hint || '',
        code: error.code || ''
      });
      return res.status(400).json({ 
        success: false,
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }

    if (!data) {
      return res.status(404).json({ 
        success: false,
        error: 'Archive entry not found',
        timestamp: new Date().toISOString()
      });
    }

    console.log('📝 Archive entry updated:', data.id);

    res.json({
      success: true,
      data: data,
      message: 'Archive entry updated successfully',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Server error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to update archive entry',
      timestamp: new Date().toISOString()
    });
  }
});

// DELETE /api/archives/:id - Delete archive entry
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('archives')
      .delete()
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('Error deleting archive:', error);
      return res.status(400).json({ 
        success: false,
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }

    if (!data) {
      return res.status(404).json({ 
        success: false,
        error: 'Archive entry not found',
        timestamp: new Date().toISOString()
      });
    }

    console.log('🗑️ Archive entry deleted:', data.id);

    res.json({
      success: true,
      data: data,
      message: 'Archive entry deleted successfully',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Server error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to delete archive entry',
      timestamp: new Date().toISOString()
    });
  }
});

module.exports = router;
