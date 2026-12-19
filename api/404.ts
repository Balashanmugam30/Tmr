// Vercel Serverless Function: Catch-all 404 for unknown /api/* endpoints
export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(404).json({
    error: 'API endpoint not found.',
    path: String(req?.url || '/api').split('?')[0],
  });
}
