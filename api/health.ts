type HealthRequest = { method?: string };
type HealthResponse = {
  setHeader(name: string, value: string): void;
  status(code: number): HealthResponse;
  json(body: unknown): void;
};

export default function handler(_req: HealthRequest, res: HealthResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    service: 'nova-control-center',
    route: 'vercel-function',
    timestamp: new Date().toISOString(),
  });
}
