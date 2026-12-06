import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { TaskList } from './task-list';
import { makeTask } from '@/test/factories';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T10:00:00'));
});

afterEach(() => {
  vi.useRealTimers();
});

function renderTaskList(props: Partial<ComponentProps<typeof TaskList>> = {}) {
  const handlers = {
    onAddTask: vi.fn(),
    onUpdateTask: vi.fn(),
    onUpdateWeights: vi.fn(),
    onDeleteTask: vi.fn(),
    onSelectTask: vi.fn(),
  };
  const user = userEvent.setup();
  const view = render(<TaskList tasks={[]} selectedTaskId={null} {...handlers} {...props} />);
  return { user, view, ...handlers };
}

function headerAddButton() {
  return screen.getByRole('button', { name: 'Add task' });
}

// 행 버튼은 태스크 이름이 들어간 aria-label로 찾는다. 펼치기 버튼은 자식이 있을 때만 있다.
function rowOf(taskName: string) {
  const row = screen.getByText(taskName).closest<HTMLElement>('.group')!;
  const button = (name: string) => within(row).getByRole('button', { name });
  return {
    row,
    get toggle() { return button(`Subtasks of ${taskName}`); },
    get addSubtask() { return button(`Add subtask to ${taskName}`); },
    get remove() { return button(`Delete ${taskName}`); },
  };
}

describe('TaskList', () => {
  describe('목록 표시', () => {
    it('태스크가 없으면 빈 상태 안내를 보여준다', () => {
      renderTaskList();

      expect(screen.getByText('No tasks yet')).toBeInTheDocument();
    });

    it('루트 태스크만 먼저 보여주고, 펼치면 자식이 나타난다', async () => {
      const { user } = renderTaskList({
        tasks: [
          makeTask({ id: 'p', name: '부모' }),
          makeTask({ id: 'c', name: '자식', parentId: 'p', weight: 100 }),
        ],
      });

      expect(screen.queryByText('자식')).not.toBeInTheDocument();
      expect(within(rowOf('부모').row).getByText('1')).toBeInTheDocument();
      expect(rowOf('부모').toggle).toHaveAttribute('aria-expanded', 'false');

      await user.click(rowOf('부모').toggle);

      expect(rowOf('부모').toggle).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText('자식')).toBeInTheDocument();
      expect(screen.getByText('100%')).toBeInTheDocument();
    });

    it('하위 작업이 없는 태스크에는 펼치기 버튼이 없다', () => {
      renderTaskList({ tasks: [makeTask({ id: 'a', name: '작업 A' })] });

      const row = rowOf('작업 A');
      expect(within(row.row).getAllByRole('button')).toHaveLength(2);
      expect(row.addSubtask).toBeInTheDocument();
      expect(row.remove).toBeInTheDocument();
    });
  });

  describe('태스크 추가', () => {
    it('기본 기간(오늘부터 7일)을 채워 루트 태스크를 추가한다', async () => {
      const { user, onAddTask } = renderTaskList();

      await user.click(headerAddButton());
      expect(screen.getByDisplayValue('2026-12-05')).toBeInTheDocument();
      expect(screen.getByDisplayValue('2026-12-12')).toBeInTheDocument();

      await user.type(screen.getByPlaceholderText('Task name'), '회의록 작성{Enter}');

      expect(onAddTask).toHaveBeenCalledWith({
        name: '회의록 작성',
        startDate: new Date('2026-12-05T00:00:00'),
        endDate: new Date('2026-12-12T00:00:00'),
        progress: 0,
        status: 'todo',
        color: '#4F46E5',
        parentId: undefined,
        weight: undefined,
      });
      expect(screen.queryByPlaceholderText('Task name')).not.toBeInTheDocument();
    });

    it('이름이 공백뿐이면 추가하지 않는다', async () => {
      const { user, onAddTask } = renderTaskList();

      await user.click(headerAddButton());
      await user.type(screen.getByPlaceholderText('Task name'), '   {Enter}');

      expect(onAddTask).not.toHaveBeenCalled();
    });

    it('Escape를 누르면 입력을 취소한다', async () => {
      const { user, onAddTask } = renderTaskList();

      await user.click(headerAddButton());
      await user.type(screen.getByPlaceholderText('Task name'), '임시{Escape}');

      expect(screen.queryByPlaceholderText('Task name')).not.toBeInTheDocument();
      expect(onAddTask).not.toHaveBeenCalled();
    });

    it('하위 태스크는 남은 가중치를 기본값으로 제안하고, 추가 후 부모를 펼친다', async () => {
      const { user, onAddTask } = renderTaskList({
        tasks: [
          makeTask({ id: 'p', name: '부모' }),
          makeTask({ id: 'a', name: '기존 자식', parentId: 'p', weight: 60 }),
        ],
      });

      await user.click(rowOf('부모').addSubtask);
      expect(screen.getByRole('spinbutton')).toHaveValue(40);

      await user.type(screen.getByPlaceholderText('Task name'), '새 자식{Enter}');

      expect(onAddTask).toHaveBeenCalledWith(expect.objectContaining({ name: '새 자식', parentId: 'p', weight: 40 }));
      expect(screen.getByText('기존 자식')).toBeInTheDocument();
    });

    it('기존 자식 가중치 합이 100 이상이면 0을 제안한다', async () => {
      const { user } = renderTaskList({
        tasks: [
          makeTask({ id: 'p', name: '부모' }),
          makeTask({ id: 'a', parentId: 'p', weight: 70 }),
          makeTask({ id: 'b', parentId: 'p', weight: 50 }),
        ],
      });

      await user.click(rowOf('부모').addSubtask);

      expect(screen.getByRole('spinbutton')).toHaveValue(0);
    });
  });

  describe('선택과 삭제', () => {
    it('행을 클릭하면 선택하고, 선택된 행을 다시 클릭하면 선택을 해제한다', async () => {
      const tasks = [makeTask({ id: 'a', name: '작업 A' })];
      const { user, onSelectTask, view } = renderTaskList({ tasks });

      await user.click(rowOf('작업 A').row);
      expect(onSelectTask).toHaveBeenLastCalledWith('a');

      view.rerender(
        <TaskList
          tasks={tasks}
          selectedTaskId="a"
          onAddTask={vi.fn()}
          onUpdateTask={vi.fn()}
          onUpdateWeights={vi.fn()}
          onDeleteTask={vi.fn()}
          onSelectTask={onSelectTask}
        />,
      );
      await user.click(rowOf('작업 A').row);
      expect(onSelectTask).toHaveBeenLastCalledWith(null);
    });

    it('삭제 버튼은 onDeleteTask만 호출하고 행을 선택하지 않는다', async () => {
      const { user, onDeleteTask, onSelectTask } = renderTaskList({
        tasks: [makeTask({ id: 'a', name: '작업 A' })],
      });

      await user.click(rowOf('작업 A').remove);

      expect(onDeleteTask).toHaveBeenCalledWith('a');
      expect(onSelectTask).not.toHaveBeenCalled();
    });
  });

  describe('상세 패널', () => {
    it('하위 작업이 없는 태스크는 슬라이더로 진행률을 수정할 수 있다', () => {
      const { onUpdateTask } = renderTaskList({
        tasks: [makeTask({ id: 'a', name: '작업 A', progress: 30 })],
        selectedTaskId: 'a',
      });

      fireEvent.change(screen.getByRole('slider'), { target: { value: '70' } });

      expect(onUpdateTask).toHaveBeenCalledWith('a', { progress: 70 });
    });

    it('하위 작업이 있으면 가중 진행률을 보여주고 직접 수정할 수 없다', () => {
      renderTaskList({
        tasks: [
          makeTask({ id: 'p', name: '부모', progress: 0 }),
          makeTask({ id: 'a', parentId: 'p', weight: 60, progress: 100 }),
          makeTask({ id: 'b', parentId: 'p', weight: 40, progress: 50 }),
        ],
        selectedTaskId: 'p',
      });

      expect(screen.getByText('80%')).toBeInTheDocument();
      expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    });

    it('상태를 바꾸면 onUpdateTask를 호출한다', async () => {
      const { user, onUpdateTask } = renderTaskList({
        tasks: [makeTask({ id: 'a', name: '작업 A' })],
        selectedTaskId: 'a',
      });

      await user.selectOptions(screen.getByRole('combobox'), 'completed');

      expect(onUpdateTask).toHaveBeenCalledWith('a', { status: 'completed' });
    });

    it('형제 가중치 합계가 100%일 때만 저장할 수 있다', async () => {
      const { user, onUpdateWeights } = renderTaskList({
        tasks: [
          makeTask({ id: 'p', name: '부모' }),
          makeTask({ id: 'a', name: '자식 A', parentId: 'p', weight: 60 }),
          makeTask({ id: 'b', name: '자식 B', parentId: 'p', weight: 40 }),
        ],
        selectedTaskId: 'a',
      });
      // [자식 A 진행률, 자식 A 가중치, 자식 B 가중치]
      const [, weightA, weightB] = screen.getAllByRole('slider');

      expect(screen.queryByRole('button', { name: '저장' })).not.toBeInTheDocument();

      fireEvent.change(weightA, { target: { value: '70' } });
      expect(screen.getByText('110%')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();

      fireEvent.change(weightB, { target: { value: '30' } });
      expect(screen.getByRole('button', { name: '저장' })).toBeEnabled();

      await user.click(screen.getByRole('button', { name: '저장' }));

      expect(onUpdateWeights).toHaveBeenCalledWith([
        { id: 'a', weight: 70 },
        { id: 'b', weight: 30 },
      ]);
      expect(screen.queryByRole('button', { name: '저장' })).not.toBeInTheDocument();
    });

    it('가중치 편집을 취소하면 원래 값으로 돌아간다', async () => {
      const { user, onUpdateWeights } = renderTaskList({
        tasks: [
          makeTask({ id: 'p', name: '부모' }),
          makeTask({ id: 'a', name: '자식 A', parentId: 'p', weight: 60 }),
          makeTask({ id: 'b', name: '자식 B', parentId: 'p', weight: 40 }),
        ],
        selectedTaskId: 'a',
      });
      const [, weightA] = screen.getAllByRole('slider');

      fireEvent.change(weightA, { target: { value: '10' } });
      await user.click(screen.getByRole('button', { name: '취소' }));

      expect(weightA).toHaveValue('60');
      expect(onUpdateWeights).not.toHaveBeenCalled();
    });
  });
});
