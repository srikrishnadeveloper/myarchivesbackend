const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

console.log('🔍 Testing Supabase connection...');
console.log('URL:', supabaseUrl);
console.log('Key length:', supabaseServiceKey?.length);

// Test with basic fetch first
async function testBasicFetch() {
  try {
    console.log('\n🌐 Testing basic fetch to Supabase...');
    const response = await fetch(`${supabaseUrl}/rest/v1/archives?select=id&limit=1`, {
      headers: {
        'apikey': supabaseServiceKey,
        'Authorization': `Bearer ${supabaseServiceKey}`,
        'Content-Type': 'application/json'
      }
    });
    
    console.log('Response status:', response.status);
    console.log('Response headers:', Object.fromEntries(response.headers));
    
    if (response.ok) {
      const data = await response.text();
      console.log('Response data:', data);
      return true;
    } else {
      console.log('Response not OK:', response.statusText);
      return false;
    }
  } catch (error) {
    console.error('❌ Basic fetch failed:', error.message);
    console.error('Error details:', error);
    return false;
  }
}

// Test with Supabase client
async function testSupabaseClient() {
  try {
    console.log('\n🔧 Testing with Supabase client...');
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
    
    const { data, error } = await supabase
      .from('archives')
      .select('id')
      .limit(1);
    
    if (error) {
      console.error('❌ Supabase client error:', error);
      return false;
    } else {
      console.log('✅ Supabase client success:', data);
      return true;
    }
  } catch (error) {
    console.error('❌ Supabase client failed:', error.message);
    console.error('Error details:', error);
    return false;
  }
}

async function runTests() {
  const basicTest = await testBasicFetch();
  const clientTest = await testSupabaseClient();
  
  console.log('\n📊 Test Results:');
  console.log('Basic fetch:', basicTest ? '✅ Success' : '❌ Failed');
  console.log('Supabase client:', clientTest ? '✅ Success' : '❌ Failed');
  
  if (!basicTest && !clientTest) {
    console.log('\n💡 Possible issues:');
    console.log('- Network connectivity problems');
    console.log('- Firewall blocking requests');
    console.log('- Corporate proxy/VPN interference');
    console.log('- DNS resolution issues');
    console.log('- SSL/TLS certificate problems');
  }
}

runTests().catch(console.error);
