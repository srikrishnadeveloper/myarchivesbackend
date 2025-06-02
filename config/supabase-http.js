const https = require('https');
const { URL } = require('url');

class SupabaseHTTPClient {
  constructor() {
    this.baseUrl = process.env.SUPABASE_URL;
    this.serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    
    if (!this.baseUrl || !this.serviceKey) {
      throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    }
  }

  async request(method, path, data = null) {
    return new Promise((resolve, reject) => {
      const url = new URL(`${this.baseUrl}/rest/v1${path}`);
      
      const options = {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: method,
        headers: {
          'Content-Type': 'application/json',
          'apikey': this.serviceKey,
          'Authorization': `Bearer ${this.serviceKey}`,
          'Prefer': 'return=representation'
        }
      };

      if (data) {
        const jsonData = JSON.stringify(data);
        options.headers['Content-Length'] = Buffer.byteLength(jsonData);
      }

      const req = https.request(options, (res) => {
        let body = '';
        
        res.on('data', (chunk) => {
          body += chunk;
        });
        
        res.on('end', () => {
          try {
            const result = body ? JSON.parse(body) : {};
            
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve({ data: result, error: null });
            } else {
              resolve({ data: null, error: result });
            }
          } catch (parseError) {
            reject(new Error(`Failed to parse response: ${parseError.message}`));
          }
        });
      });

      req.on('error', (error) => {
        reject(error);
      });

      if (data) {
        req.write(JSON.stringify(data));
      }
      
      req.end();
    });
  }

  async select(table, options = {}) {
    let path = `/${table}`;
    const params = new URLSearchParams();
    
    if (options.select) {
      params.append('select', options.select);
    }
    
    if (options.limit) {
      params.append('limit', options.limit);
    }
    
    if (options.order) {
      params.append('order', options.order);
    }

    if (options.eq) {
      for (const [key, value] of Object.entries(options.eq)) {
        params.append(key, `eq.${value}`);
      }
    }
    
    if (params.toString()) {
      path += '?' + params.toString();
    }
    
    return this.request('GET', path);
  }

  async insert(table, data) {
    return this.request('POST', `/${table}`, data);
  }

  async update(table, id, data) {
    return this.request('PATCH', `/${table}?id=eq.${id}`, data);
  }

  async delete(table, id) {
    return this.request('DELETE', `/${table}?id=eq.${id}`);
  }

  // Test connection
  async testConnection() {
    try {
      console.log('🔍 Testing HTTP connection to Supabase...');
      const result = await this.select('archives', { limit: 1 });
      
      if (result.error) {
        console.error('❌ Connection test failed:', result.error);
        return false;
      } else {
        console.log('✅ HTTP connection successful');
        return true;
      }
    } catch (error) {
      console.error('❌ HTTP connection failed:', error.message);
      return false;
    }
  }
}

const supabaseHTTP = new SupabaseHTTPClient();

// Test connection on load
supabaseHTTP.testConnection();

module.exports = supabaseHTTP;
