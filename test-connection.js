const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

async function testConnection() {
    console.log('Testing Supabase connection...');
    console.log('SUPABASE_URL:', process.env.SUPABASE_URL);
    console.log('SERVICE_ROLE_KEY present:', !!process.env.SUPABASE_SERVICE_ROLE_KEY);
    
    const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    
    try {
        // Test basic connectivity
        console.log('\n1. Testing basic query...');
        const { data, error } = await supabase
            .from('archives')
            .select('count(*)')
            .limit(1);
        
        if (error) {
            console.error('Database Error:', error);
        } else {
            console.log('✅ Database connection successful!');
            console.log('Response:', data);
        }
        
        // Test table structure
        console.log('\n2. Testing table structure...');
        const { data: tableData, error: tableError } = await supabase
            .from('archives')
            .select('*')
            .limit(1);
            
        if (tableError) {
            console.error('Table Error:', tableError);
        } else {
            console.log('✅ Table access successful!');
            console.log('Sample data:', tableData);
        }
        
    } catch (err) {
        console.error('Connection Error:', err);
        console.error('Error details:', {
            name: err.name,
            message: err.message,
            cause: err.cause
        });
    }
}

testConnection();
