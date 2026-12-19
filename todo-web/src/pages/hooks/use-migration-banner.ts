import { useState, useEffect, useCallback, useRef } from 'react';
import { useMigration } from './use-migration';
import { canResumeMigration, clearMigrationLock, hasGuestTasks, isMigrationLockedBy } from './guest-storage';

type MigrationBannerOptions = {
  loading: boolean;
  isGuest: boolean;
  userEmail: string | null;
  refetch: () => void;
};

function buttonLabelFor(isMigrating: boolean, failed: boolean): string {
  if (isMigrating) return '가져오는 중...';
  if (failed) return '다시 시도';
  return '가져오기';
}

// 게스트 할일 가져오기 배너의 상태. 페이지를 열 때 이어 갈지 물을지 정하고, 가져오기와 건너뛰기를 처리한다.
export function useMigrationBanner({ loading, isGuest, userEmail, refetch }: MigrationBannerOptions) {
  const [showBanner, setShowBanner] = useState(false);
  // 가져올지 묻거나 이어 갈지를 이 페이지에서 이미 정했는지. 건너뛴 가져오기가 목록을 다시 읽을 때마다
  // 다시 시작되거나 배너가 다시 뜨지 않게 한다. 모두 가져오면 되돌려, 그 뒤 생긴 게스트 할일은 다시 확인한다.
  const checkedRef = useRef(false);
  const onComplete = useCallback(() => {
    // 보내는 동안 다른 탭이 추가한 할일이 남아 있으면 이어서 가져올지 다시 묻는다.
    const remaining = hasGuestTasks();
    setShowBanner(remaining);
    if (!remaining) checkedRef.current = false;
    refetch();
  }, [refetch]);
  const { migrate, isMigrating, error, clearError } = useMigration(onComplete, userEmail);

  // 보내는 동안에도 배너를 열어 두고, 끝나면 onComplete가 닫는다.
  // migrate는 오류를 안에서 모두 처리해 거부되지 않으므로 기다리지 않는다.
  const start = useCallback(() => {
    setShowBanner(true);
    void migrate();
  }, [migrate]);
  const skip = useCallback(() => {
    setShowBanner(false);
    clearError();
    // 이 탭에서 실패한 가져오기를 건너뛰면 새로고침해도 자동으로 이어 가지 않는다.
    // 확인 배너에서 건너뛸 때 이 계정의 잠금이 있다면 다른 탭이 보내는 중이므로 남긴다. 다른 계정의 잠금도 그 계정이 정하도록 남긴다.
    if (error !== null && userEmail && isMigrationLockedBy(userEmail)) clearMigrationLock();
  }, [clearError, error, userEmail]);

  useEffect(() => {
    if (checkedRef.current) return;
    if (!loading && !isGuest && userEmail && hasGuestTasks()) {
      checkedRef.current = true;
      // 같은 계정이 시작했고 그 뒤 추가된 할일이 없을 때만 자동으로 이어 간다. 아니면 배너로 확인한다.
      if (canResumeMigration(userEmail)) {
        void migrate('resume');
      } else {
        setShowBanner(true);
      }
    }
  }, [loading, isGuest, userEmail, migrate]);

  return {
    // 자동으로 이어 가다 실패해도 배너로 알리고 다시 시도할 수 있게 한다.
    // 다른 탭에서 로그아웃해 게스트 화면으로 바뀌었으면 가져올 계정이 없으므로 숨긴다.
    visible: !isGuest && (showBanner || error !== null),
    banner: {
      isMigrating,
      errorMessage: error === null ? null : `가져오기에 실패했습니다: ${error}`,
      buttonLabel: buttonLabelFor(isMigrating, error !== null),
      onStart: start,
      onSkip: skip,
    },
  };
}
