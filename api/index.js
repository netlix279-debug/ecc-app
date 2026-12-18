// Vercel Serverless Function: seluruh API Express dilayani lewat /api/*
// (lihat rewrites di vercel.json). Untuk lokal tetap pakai `npm run dev -w backend`.
import { app } from '../backend/src/app.js';

export default app;
