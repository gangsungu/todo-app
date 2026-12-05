import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      // 서비스 대상(한국) 기준으로 날짜 직렬화를 검증한다.
      // UTC인 CI에서는 타임존 관련 버그가 드러나지 않으므로 고정한다.
      env: { TZ: 'Asia/Seoul' },
      mockReset: true,
      restoreMocks: true,
      unstubGlobals: true,
    },
  }),
)
