export async function taskAdjusterSetting(account: string, enabled?: boolean): Promise<boolean> {
  const response = await fetch('/time-sensitive-settings', enabled === undefined ? {
    headers: { accept: 'application/json', 'x-leaf-account': account }
  } : {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', 'x-leaf-account': account },
    body: JSON.stringify({ enabled })
  });
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('Session expired. Reload to sign in again.');
  const data: unknown = await response.json();
  if (!response.ok)
    throw new Error(data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
      ? data.message : 'Could not load the time-sensitive task adjuster setting.');
  if (!data || typeof data !== 'object' || !('enabled' in data) || typeof data.enabled !== 'boolean')
    throw new Error('The time-sensitive task adjuster setting returned an invalid response.');
  return data.enabled;
}
