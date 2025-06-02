const supabase = require('../config/supabase');

async function setupDatabase() {
  console.log('🔧 Setting up database schema...');

  try {
    // Create the archives table
    const { error: tableError } = await supabase.rpc('create_archives_table');
    
    // If RPC doesn't exist, we'll create the table using raw SQL
    if (tableError && tableError.code === '42883') {
      console.log('📝 Creating archives table with SQL...');
      
      const createTableSQL = `
        -- Create archives table if it doesn't exist
        CREATE TABLE IF NOT EXISTS archives (
          id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
          number DECIMAL NOT NULL,
          timestamp TIMESTAMPTZ NOT NULL,
          metadata JSONB DEFAULT '{}',
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );

        -- Create indexes for better performance
        CREATE INDEX IF NOT EXISTS idx_archives_timestamp ON archives(timestamp);
        CREATE INDEX IF NOT EXISTS idx_archives_created_at ON archives(created_at);
        CREATE INDEX IF NOT EXISTS idx_archives_number ON archives(number);

        -- Create updated_at trigger
        CREATE OR REPLACE FUNCTION update_updated_at_column()
        RETURNS TRIGGER AS $$
        BEGIN
          NEW.updated_at = NOW();
          RETURN NEW;
        END;
        $$ language 'plpgsql';

        -- Drop trigger if exists and create new one
        DROP TRIGGER IF EXISTS update_archives_updated_at ON archives;
        CREATE TRIGGER update_archives_updated_at
          BEFORE UPDATE ON archives
          FOR EACH ROW
          EXECUTE FUNCTION update_updated_at_column();

        -- Enable Row Level Security (RLS)
        ALTER TABLE archives ENABLE ROW LEVEL SECURITY;

        -- Create policy for service role (full access)
        DROP POLICY IF EXISTS "Service role can do everything" ON archives;
        CREATE POLICY "Service role can do everything" ON archives
          FOR ALL USING (auth.role() = 'service_role');

        -- Create policy for authenticated users (read access)
        DROP POLICY IF EXISTS "Authenticated users can read archives" ON archives;
        CREATE POLICY "Authenticated users can read archives" ON archives
          FOR SELECT USING (auth.role() = 'authenticated');

        -- Enable realtime for the table
        ALTER PUBLICATION supabase_realtime ADD TABLE archives;
      `;

      // Execute the SQL
      const { error: sqlError } = await supabase.rpc('exec_sql', { 
        sql: createTableSQL 
      });

      if (sqlError) {
        console.error('❌ Error creating table with SQL RPC:', sqlError);
        // Let's try a different approach - individual queries
        await createTableIndividually();
      } else {
        console.log('✅ Archives table created successfully with SQL RPC');
      }
    } else if (tableError) {
      console.error('❌ Error creating archives table:', tableError);
      await createTableIndividually();
    } else {
      console.log('✅ Archives table created successfully with RPC');
    }

    // Verify table creation
    const { data: tableExists, error: checkError } = await supabase
      .from('archives')
      .select('count')
      .limit(1);

    if (checkError && checkError.code !== 'PGRST116') {
      console.error('❌ Error verifying table creation:', checkError);
      return false;
    }

    console.log('✅ Database setup completed successfully');
    console.log('📊 Archives table is ready for use');
    
    return true;
  } catch (error) {
    console.error('❌ Database setup failed:', error);
    return false;
  }
}

async function createTableIndividually() {
  console.log('📝 Creating table with individual queries...');
  
  try {
    // Check if table exists first
    const { data, error } = await supabase
      .from('archives')
      .select('id')
      .limit(1);

    if (!error) {
      console.log('✅ Archives table already exists');
      return true;
    }

    if (error.code === 'PGRST116') {
      console.log('📝 Table does not exist, please create it manually in Supabase Dashboard');
      console.log('\n🛠️  SQL to run in Supabase SQL Editor:');
      console.log(`
-- Create archives table
CREATE TABLE archives (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  number DECIMAL NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes
CREATE INDEX idx_archives_timestamp ON archives(timestamp);
CREATE INDEX idx_archives_created_at ON archives(created_at);
CREATE INDEX idx_archives_number ON archives(number);

-- Create updated_at trigger
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_archives_updated_at
  BEFORE UPDATE ON archives
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- Enable RLS
ALTER TABLE archives ENABLE ROW LEVEL SECURITY;

-- Create policies
CREATE POLICY "Service role can do everything" ON archives
  FOR ALL USING (auth.role() = 'service_role');

CREATE POLICY "Authenticated users can read archives" ON archives
  FOR SELECT USING (auth.role() = 'authenticated');
      `);
      
      console.log('\n📌 After creating the table, also enable Realtime:');
      console.log('   1. Go to Database > Replication in Supabase Dashboard');
      console.log('   2. Add "archives" table to the publication');
      
      return false;
    }

    console.error('❌ Unexpected error checking table:', error);
    return false;
  } catch (error) {
    console.error('❌ Error in createTableIndividually:', error);
    return false;
  }
}

async function seedSampleData() {
  console.log('🌱 Seeding sample data...');

  try {
    // Check if data already exists
    const { data: existingData, error: checkError } = await supabase
      .from('archives')
      .select('id')
      .limit(1);

    if (checkError) {
      console.log('⚠️ Cannot check existing data, skipping seed');
      return false;
    }

    if (existingData && existingData.length > 0) {
      console.log('📊 Data already exists, skipping seed');
      return true;
    }

    // Create sample data
    const sampleData = [
      {
        number: 42.5,
        timestamp: new Date(Date.now() - 3600000).toISOString(), // 1 hour ago
        metadata: { source: 'sensor_1', location: 'room_a' }
      },
      {
        number: 37.2,
        timestamp: new Date(Date.now() - 1800000).toISOString(), // 30 minutes ago
        metadata: { source: 'sensor_2', location: 'room_b' }
      },
      {
        number: 55.8,
        timestamp: new Date().toISOString(), // now
        metadata: { source: 'sensor_1', location: 'room_a' }
      }
    ];

    const { data, error } = await supabase
      .from('archives')
      .insert(sampleData)
      .select();

    if (error) {
      console.error('❌ Error seeding data:', error);
      return false;
    }

    console.log(`✅ Seeded ${data.length} sample records`);
    return true;
  } catch (error) {
    console.error('❌ Error in seedSampleData:', error);
    return false;
  }
}

module.exports = {
  setupDatabase,
  seedSampleData
};
