const { setupDatabase, seedSampleData } = require('./utils/dbSetup');

async function initializeProject() {
  console.log('🚀 Initializing Archives Backend...\n');

  // Check environment variables
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('❌ Missing required environment variables!');
    console.error('Please copy .env.example to .env and configure your Supabase credentials.');
    process.exit(1);
  }

  console.log('✅ Environment variables found');

  // Setup database
  const dbSetup = await setupDatabase();
  if (!dbSetup) {
    console.log('⚠️ Database setup incomplete. Please check the instructions above.');
    return;
  }

  // Ask user if they want sample data
  console.log('\n🌱 Would you like to add sample data? (This will add 3 test records)');
  console.log('   You can skip this if you plan to add data through your frontend.');
  
  // For now, we'll skip automatic seeding to avoid issues
  console.log('   Skipping sample data for now. You can add data via the API endpoints.');

  console.log('\n✅ Project initialization completed!');
  console.log('\n🚀 Next steps:');
  console.log('   1. Run: npm run dev');
  console.log('   2. Server will start on http://localhost:3000');
  console.log('   3. Test with: curl http://localhost:3000/health');
  console.log('   4. Check the README.md for API documentation');
}

// Only run if this file is executed directly
if (require.main === module) {
  require('dotenv').config();
  initializeProject().catch(console.error);
}

module.exports = { initializeProject };
