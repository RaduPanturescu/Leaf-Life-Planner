export type ProfileFeature = {
  id: string;
  title: string;
  description: string;
  enabled: boolean;
  disabled: boolean;
  change: (enabled: boolean) => Promise<void>;
  help?: string;
  error?: string;
  retry?: () => Promise<void>;
  retryDisabled?: boolean;
};

export function profileFeatureGroups<T>(features: readonly T[]) {
  return { visible: features.slice(0, 3), more: features.slice(3) };
}
