type MigrationBannerProps = {
  variant: 'mobile' | 'desktop';
  isMigrating: boolean;
  errorMessage: string | null;
  buttonLabel: string;
  onStart: () => void;
  onSkip: () => void;
};

// 모바일은 좁은 화면에 맞춰 글자와 여백을 줄이고 문구를 짧게 쓴다.
const STYLES = {
  mobile: {
    container: 'px-4 gap-3',
    text: 'text-xs',
    actions: 'gap-2 flex-shrink-0',
    startButton: 'text-xs px-3 py-1',
    question: '이전에 작성한 작업을 가져올까요?',
  },
  desktop: {
    container: 'px-6',
    text: 'text-sm',
    actions: 'gap-3',
    startButton: 'text-sm px-4 py-1.5',
    question: '이전에 작성한 작업을 현재 계정으로 가져올까요?',
  },
};

// 게스트 할일 가져오기 배너. 가져오는 동안에는 두 버튼을 모두 막는다.
export function MigrationBanner({ variant, isMigrating, errorMessage, buttonLabel, onStart, onSkip }: Readonly<MigrationBannerProps>) {
  const style = STYLES[variant];
  return (
    <div className={`bg-indigo-50 border-b border-indigo-100 ${style.container} py-2.5 flex items-center justify-between`}>
      <p className={`${style.text} ${errorMessage ? 'text-red-600' : 'text-indigo-700'}`}>
        {errorMessage ?? style.question}
      </p>
      <div className={`flex items-center ${style.actions}`}>
        <button
          onClick={onSkip}
          disabled={isMigrating}
          className={`${style.text} text-gray-500 hover:text-gray-700 disabled:opacity-50`}
        >
          건너뛰기
        </button>
        <button
          onClick={onStart}
          disabled={isMigrating}
          className={`${style.startButton} font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-md transition-colors`}
        >
          {buttonLabel}
        </button>
      </div>
    </div>
  );
}
