const { environment } = require('./src/environments/environment.test.ts');

module.exports = config => {
  config.set({
    frameworks: ['jasmine'],
    browsers: ['Chrome'],
    proxies: {
      '/api/': { target: `${environment.apiUrl}/`, changeOrigin: true },
    },
  });
};
