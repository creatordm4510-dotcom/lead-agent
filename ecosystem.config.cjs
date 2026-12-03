// PM2 config for this project only. Start: pm2 start ecosystem.config.cjs
// Manage only by name: pm2 restart lead-agent / pm2 stop lead-agent / pm2 logs lead-agent
// Never use "pm2 ... all": another project (specteh-bot) runs on this server.
module.exports = {
  apps: [
    {
      name: 'lead-agent',
      script: 'src/jobs/bot.js',
      cwd: __dirname,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 10000,
      max_memory_restart: '400M',
      time: true,
      env: { NODE_ENV: 'production', TZ: 'Europe/Kyiv' },
    },
  ],
};
