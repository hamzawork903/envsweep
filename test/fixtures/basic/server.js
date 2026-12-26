const port = process.env.PORT || 3000;
const key = process.env["API_KEY"];

const { DB_HOST, DB_PORT: dbPort = 5432 } = process.env;

module.exports = { port, key, DB_HOST, dbPort };
