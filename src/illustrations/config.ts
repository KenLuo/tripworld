import { storageConfigFromEnv } from "@/storage/s3";

import { activeProviderId, imageProviderFromEnv, IMAGE_PROVIDERS } from "./provider";

/** 示意圖的設定：儲存（R2）與採用中的圖像生成服務；缺任何一項時不能生成，已生成的圖仍可顯示（需要儲存設定）。 */
export function illustrationSetup(env: NodeJS.ProcessEnv = process.env) {
  const storage = storageConfigFromEnv(env);
  const active = activeProviderId(env);
  return {
    storage,
    active,
    canGenerate: !!storage && !!active,
    available: IMAGE_PROVIDERS.filter((id) => imageProviderFromEnv(id, env)),
  };
}
