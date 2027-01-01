<script lang="ts">
  import { profileFeatureGroups, type ProfileFeature } from './profile-features';

  let { features }: { features: ProfileFeature[] } = $props();
  const groups = $derived(profileFeatureGroups(features));
</script>

<section class="profile-card">
  <h2>Features</h2>
  {#snippet featureRow(feature: ProfileFeature)}
    <div class="profile-feature">
      <label class="profile-setting-row profile-feature-setting">
        <span class="profile-setting-copy">
          <strong>{feature.title}</strong>
          <small>{feature.description}</small>
        </span>
        <input type="checkbox" checked={feature.enabled} disabled={feature.disabled} class="profile-toggle"
          onchange={(event) => {
            const enabled = event.currentTarget.checked;
            event.currentTarget.checked = feature.enabled;
            void feature.change(enabled);
          }} />
      </label>
      {#if feature.help}<p class="muted">{feature.help}</p>{/if}
      {#if feature.error}
        <p class="error" role="alert">{feature.error}</p>
        {#if feature.retry}<button type="button" class="secondary" disabled={feature.retryDisabled} onclick={feature.retry}>Retry</button>{/if}
      {/if}
    </div>
  {/snippet}
  <div class="profile-features">
    {#each groups.visible as feature (feature.id)}
      {@render featureRow(feature)}
    {/each}
    {#if groups.more.length}
      <details class="profile-more-features">
        <summary>More features ({groups.more.length})</summary>
        {#each groups.more as feature (feature.id)}
          {@render featureRow(feature)}
        {/each}
      </details>
    {/if}
  </div>
</section>
