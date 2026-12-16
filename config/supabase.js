const { createClient } = require('@supabase/supabase-js');

// Ensure dotenv is loaded
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  if (process.env.ARCHIVE_DEMO === 'true') {
    const disabled = () => {
      throw new Error('Supabase is intentionally disabled in ARCHIVE_DEMO mode');
    };
    module.exports = { from: disabled };
    module.exports.testConnection = async () => true;
    return;
  }
  console.error('❌ Missing Supabase environment variables');
  console.error('SUPABASE_URL:', supabaseUrl ? 'Set' : 'Missing');
  console.error('SUPABASE_SERVICE_ROLE_KEY:', supabaseServiceKey ? `Set (${supabaseServiceKey.length} chars)` : 'Missing');
  console.error('Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your .env file');
  process.exit(1);
}

// Create Supabase client with service role key for backend operations
const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  },
  realtime: {
    params: {
      eventsPerSecond: 2
    }
  },
  global: {
    headers: {
      'User-Agent': 'archives-backend/1.0.0'
    }
  }
});

// Test connection with retries
async function testConnection() {
  const maxRetries = 3;
  let attempt = 0;
  
  while (attempt < maxRetries) {
    try {
      console.log(`🔍 Testing Supabase connection (attempt ${attempt + 1}/${maxRetries})...`);
      
      // Use a simple select query to test connectivity
      const { data, error } = await supabase
        .from('archives')
        .select('id')
        .limit(1);
      
      if (error) {
        console.error(`❌ Supabase query error (attempt ${attempt + 1}):`, {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code
        });
        
        if (attempt === maxRetries - 1) {
          return false;
        }
        
        // Wait before retry
        await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
        attempt++;
        continue;
      }
      
      console.log('✅ Supabase connection successful');
      return true;
    } catch (error) {
      console.error(`❌ Supabase connection failed (attempt ${attempt + 1}):`, {
        message: error.message,
        stack: error.stack?.substring(0, 200) + '...'
      });
      
      if (attempt === maxRetries - 1) {
        return false;
      }
      
      // Wait before retry
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
      attempt++;
    }
  }
  
  return false;
}

// Don't test connection immediately when module is loaded
// Let the calling code decide when to test
module.exports = supabase;
module.exports.testConnection = testConnection;
