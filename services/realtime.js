const supabase = require('../config/supabase');

class RealtimeService {
  constructor() {
    this.channels = new Map();
    this.isInitialized = false;
  }

  initialize() {
    if (this.isInitialized) {
      console.log('🔄 Realtime service already initialized');
      return;
    }

    try {
      // Subscribe to archives table changes
      this.subscribeToArchives();
      this.isInitialized = true;
      console.log('✅ Realtime service initialized');
    } catch (error) {
      console.error('❌ Failed to initialize realtime service:', error);
    }
  }

  subscribeToArchives() {
    const channel = supabase
      .channel('archives-changes')
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to all events (INSERT, UPDATE, DELETE)
          schema: 'public',
          table: 'archives'
        },
        (payload) => {
          console.log('📡 Database change detected:', {
            event: payload.eventType,
            table: payload.table,
            timestamp: new Date().toISOString()
          });

          // Handle different types of changes
          switch (payload.eventType) {
            case 'INSERT':
              this.handleInsert(payload.new);
              break;
            case 'UPDATE':
              this.handleUpdate(payload.old, payload.new);
              break;
            case 'DELETE':
              this.handleDelete(payload.old);
              break;
            default:
              console.log('Unknown event type:', payload.eventType);
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('✅ Successfully subscribed to archives table changes');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('❌ Error subscribing to archives table changes');
        } else if (status === 'TIMED_OUT') {
          console.error('⏰ Subscription to archives table timed out');
        } else {
          console.log('📡 Subscription status:', status);
        }
      });

    this.channels.set('archives', channel);
  }

  handleInsert(newRecord) {
    console.log('➕ New archive entry added:', {
      id: newRecord.id,
      number: newRecord.number,
      timestamp: newRecord.timestamp
    });

    // Here you can add custom logic for handling new inserts
    // For example:
    // - Send notifications
    // - Update cached data
    // - Trigger webhooks
    // - Process the new data

    this.processNewArchiveEntry(newRecord);
  }

  handleUpdate(oldRecord, newRecord) {
    console.log('📝 Archive entry updated:', {
      id: newRecord.id,
      oldNumber: oldRecord.number,
      newNumber: newRecord.number,
      timestamp: newRecord.updated_at
    });

    // Handle update logic here
    this.processUpdatedArchiveEntry(oldRecord, newRecord);
  }

  handleDelete(deletedRecord) {
    console.log('🗑️ Archive entry deleted:', {
      id: deletedRecord.id,
      number: deletedRecord.number,
      timestamp: new Date().toISOString()
    });

    // Handle delete logic here
    this.processDeletedArchiveEntry(deletedRecord);
  }

  processNewArchiveEntry(record) {
    // Custom processing logic for new entries
    // You can add your specific business logic here
    
    // Example: Log statistics
    console.log(`📊 Processing new entry with number: ${record.number}`);
    
    // Example: Validate data ranges
    if (record.number < 0) {
      console.warn('⚠️ Warning: Negative number detected:', record.number);
    }
    
    // Add your custom processing here
  }

  processUpdatedArchiveEntry(oldRecord, newRecord) {
    // Custom processing logic for updated entries
    const numberChange = newRecord.number - oldRecord.number;
    
    if (numberChange !== 0) {
      console.log(`📈 Number changed by: ${numberChange}`);
    }
    
    // Add your custom processing here
  }

  processDeletedArchiveEntry(record) {
    // Custom processing logic for deleted entries
    console.log(`🗂️ Cleaning up resources for deleted entry: ${record.id}`);
    
    // Add your custom cleanup logic here
  }

  // Method to broadcast custom events to specific channels
  async broadcastEvent(channel, event, payload) {
    try {
      const { error } = await supabase
        .channel(channel)
        .send({
          type: 'broadcast',
          event: event,
          payload: payload
        });

      if (error) {
        console.error('Error broadcasting event:', error);
        return false;
      }

      console.log(`📡 Event broadcasted: ${event} on channel: ${channel}`);
      return true;
    } catch (error) {
      console.error('Error in broadcastEvent:', error);
      return false;
    }
  }

  // Method to unsubscribe from all channels
  cleanup() {
    console.log('🧹 Cleaning up realtime subscriptions...');
    
    for (const [channelName, channel] of this.channels) {
      try {
        supabase.removeChannel(channel);
        console.log(`✅ Unsubscribed from ${channelName}`);
      } catch (error) {
        console.error(`❌ Error unsubscribing from ${channelName}:`, error);
      }
    }
    
    this.channels.clear();
    this.isInitialized = false;
    console.log('🧹 Realtime service cleanup completed');
  }

  // Get current subscription status
  getStatus() {
    return {
      initialized: this.isInitialized,
      activeChannels: Array.from(this.channels.keys()),
      channelCount: this.channels.size
    };
  }
}

// Create singleton instance
const realtimeService = new RealtimeService();

// Cleanup on process termination
process.on('SIGTERM', () => {
  realtimeService.cleanup();
});

process.on('SIGINT', () => {
  realtimeService.cleanup();
});

module.exports = realtimeService;
