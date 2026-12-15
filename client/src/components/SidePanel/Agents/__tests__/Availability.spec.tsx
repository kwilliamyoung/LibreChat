import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { PrincipalType, dataService } from 'librechat-data-provider';
import Availability from '../Availability';

/** One object for every render. A fresh object each call retriggers the editor effect forever. */
const mockAvailability = {
  openNow: false,
  nextChangeAt: '2026-01-10T15:00:00.000Z',
  serverTimeZone: 'UTC',
  rules: [
    {
      subjectType: 'everyone',
      mode: 'windows',
      timezone: 'America/New_York',
      windows: [{ days: [6, 7], start: '10:00', end: '12:00' }],
      openNow: false,
    },
    {
      subjectType: 'group',
      subjectId: 'group-kids',
      mode: 'windows',
      timezone: 'America/New_York',
      windows: [{ days: [1, 2, 3, 4, 5], start: '15:00', end: '17:00' }],
      name: 'Kids',
      openNow: true,
    },
    {
      subjectType: 'user',
      subjectId: 'child-ava',
      mode: 'always',
      name: 'Ava',
      openNow: true,
    },
    {
      subjectType: 'user',
      subjectId: 'child-ben',
      mode: 'never',
      name: 'Ben',
      openNow: false,
    },
  ],
};

jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: mockAvailability }),
  useMutation: (
    run: () => Promise<unknown>,
    options?: { onSuccess?: (value: unknown) => void; onError?: (error: unknown) => void },
  ) => ({
    mutate: () => {
      void Promise.resolve(run()).then(
        (value) => options?.onSuccess?.(value),
        (error) => options?.onError?.(error),
      );
    },
    isLoading: false,
  }),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));

const mockShowToast = jest.fn();

jest.mock('@librechat/client', () => ({
  useToastContext: () => ({ showToast: (...args: unknown[]) => mockShowToast(...args) }),
  Button: ({
    children,
    variant: _variant,
    size: _size,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) => (
    <button {...props}>{children}</button>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options?.['0'] != null ? `${key} ${options['0']}` : key,
  useAuthContext: () => ({ user: { role: 'ADMIN' } }),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: { agentAvailability: true } }),
}));

jest.mock('~/components/Sharing/PeoplePicker/UnifiedPeopleSearch', () => ({
  __esModule: true,
  default: ({
    placeholder,
    onAddPeople,
  }: {
    placeholder?: string;
    onAddPeople: (people: Array<{ id?: string; type: string; name?: string }>) => void;
  }) => (
    <button
      type="button"
      onClick={() => onAddPeople([{ id: 'group-cousins', type: 'group', name: 'Cousins' }])}
    >
      {placeholder}
    </button>
  ),
}));

jest.mock('librechat-data-provider', () => ({
  PrincipalType: { USER: 'user', GROUP: 'group', PUBLIC: 'public', ROLE: 'role' },
  QueryKeys: { agents: 'agents' },
  SystemRoles: { ADMIN: 'ADMIN', USER: 'USER' },
  dataService: {
    getAgentAvailability: jest.fn(),
    updateAgentAvailability: jest.fn().mockResolvedValue({
      rules: [],
      openNow: true,
      nextChangeAt: null,
      serverTimeZone: 'UTC',
    }),
  },
}));

describe('Availability editor', () => {
  beforeEach(() => {
    mockShowToast.mockClear();
  });

  it('shows the group and each child with the hours and status that will be enforced', () => {
    render(<Availability agentId="agent_fun" />);

    expect(screen.getByText('com_ui_agent_availability_several')).toBeInTheDocument();
    expect(screen.getByText('com_ui_agent_availability_server_zone UTC')).toBeInTheDocument();
    expect(screen.getAllByText(/America\/New_York/).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('com_ui_agent_availability_default')).toHaveValue('windows');
    expect(screen.getByLabelText('com_ui_agent_availability_group: Kids')).toHaveValue('windows');
    expect(screen.getByLabelText('Ava')).toHaveValue('always');
    expect(screen.getByLabelText('Ben')).toHaveValue('never');
    expect(screen.getByText(/com_ui_agent_availability_group: Kids · com_ui_agent_availability_open/)).toBeInTheDocument();
    expect(screen.getByText(/Ava · com_ui_agent_availability_open/)).toBeInTheDocument();
    expect(screen.getByText(/Ben · com_ui_agent_availability_closed/)).toBeInTheDocument();
  });

  it('saves a new group beside the different rule already set for each child', async () => {
    render(<Availability agentId="agent_fun" />);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_agent_availability_exception' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_agent_availability_saved UTC',
    });

    expect(dataService.updateAgentAvailability).toHaveBeenCalledWith(
      'agent_fun',
      expect.objectContaining({
        rules: expect.arrayContaining([
          expect.objectContaining({ subjectType: 'group', subjectId: 'group-kids', mode: 'windows' }),
          expect.objectContaining({ subjectType: 'user', subjectId: 'child-ava', mode: 'always' }),
          expect.objectContaining({ subjectType: 'user', subjectId: 'child-ben', mode: 'never' }),
          expect.objectContaining({ subjectType: PrincipalType.GROUP, subjectId: 'group-cousins', mode: 'never' }),
        ]),
      }),
    );
  });

  it('shows the API rejection and leaves the hours unchanged', async () => {
    jest.mocked(dataService.updateAgentAvailability).mockRejectedValueOnce({
      response: { data: { code: 'availability_end' } },
    });
    render(<Availability agentId="agent_fun" />);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_agent_availability_error_end',
      status: 'error',
    });
    expect(mockShowToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('com_ui_agent_availability_saved') }),
    );
    expect(screen.getByLabelText('com_ui_agent_availability_default')).toHaveValue('windows');
    expect(screen.getByLabelText('Ava')).toHaveValue('always');
    expect(screen.getByLabelText('Ben')).toHaveValue('never');
  });
});
