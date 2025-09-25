// Import the new beautify-citations route
import beautifyCitationsRouter from './routes/beautify-citations';

// ...existing code...

// Add the route
app.use('/api/beautify-citations', beautifyCitationsRouter);

// ...existing code...