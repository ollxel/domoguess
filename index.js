// The Vercel Express adapter detects the backend by inspecting this entrypoint,
// so keep a direct import of the framework here (not only in server/index.js).
import express from 'express';
import { app } from './server/index.js';

// Keep the direct framework import explicit for Vercel's static entrypoint scanner.
void express;

export default app;
