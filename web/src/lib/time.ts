export function formatMinutes(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function validTaskDuration(value: string, minimum = 15) {
  return /^\d+$/.test(value) && Number(value) >= minimum && Number(value) <= 1440;
}

export function parseTaskDuration(value: string, minimum = 15) {
  if (!/^([01]\d|2[0-4]):[0-5]\d$/.test(value)) return undefined;
  const minutes = Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  return validTaskDuration(String(minutes), minimum) ? minutes : undefined;
}

export function formatDurationInput(value: string, position: number) {
  const before = value.slice(0, position).replace(/\D/g, '').length;
  const digits = value.replace(/\D/g, '').slice(0, 4);
  const formatted = digits.length > 2 ? digits.slice(0, 2) + ':' + digits.slice(2) : digits;
  return { value: formatted, caret: Math.min(formatted.length, before + (before > 2 ? 1 : 0)) };
}
