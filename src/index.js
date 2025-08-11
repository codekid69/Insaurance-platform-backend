// Load env
require('dotenv').config({ path: require('path').resolve(__dirname, './config/.env') });

const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const { connectDB } = require('./config/db');

const authRoutes = require('./routes/auth.routes');
const kycRoutes = require('./routes/kyc.routes');
const requestsRoutes = require('./routes/requests.routes');
const bidsRoutes = require('./routes/bids.routes');
const consortiumRoutes = require('./routes/consortium.routes');
const providerRoutes = require('./routes/provider.routes');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.set('io', io);
app.use(cors());
app.use(express.json());

app.get('/', (_, res) => res.json({ ok: true, service: 'Insurance Marketplace API' }));

// Routes
app.use('/auth', authRoutes);
app.use('/kyc', kycRoutes);
app.use('/requests', requestsRoutes);
app.use('/requests/:requestId/bids', bidsRoutes);
// (optional normalize)
app.use('/requests/:requestId/consortium', consortiumRoutes);
app.use('/providers', providerRoutes);

io.on('connection', (socket) => {
  console.log('🔌 client connected:', socket.id);
  socket.on('disconnect', () => console.log('🔌 client disconnected:', socket.id));
});

// --- Single connect + listen ---
const PORT = process.env.PORT || 5001;
const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('❌ MONGODB_URI missing in .env');
  process.exit(1);
}

(async () => {
  await connectDB(uri);
  server.listen(PORT, () => {
    console.log(`🚀 Server listening on http://localhost:${PORT}`);
  });
})();
