const sequelize = require('./server/config/connection');
sequelize.query("SELECT * FROM app.negative_prerequisites WHERE batch = 'UGLE2023' AND major = 'Finance'")
  .then(r => { 
      console.log(r[0]); 
      process.exit(0); 
  });
