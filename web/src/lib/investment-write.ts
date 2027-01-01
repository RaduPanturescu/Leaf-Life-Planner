let pending: Promise<void> | undefined;
let uncertain = false;

export async function awaitInvestmentWrites() {
  await pending;
  return uncertain;
}

export function investmentWrite<T>(operation: () => Promise<T>): Promise<T> {
  if (pending || uncertain) throw new Error('Reload to verify your holdings before trying again.');
  const result = operation();
  const settled = result.then(
    () => {},
    () => { uncertain = true; }
  ).finally(() => { pending = undefined; });
  pending = settled;
  return result;
}
