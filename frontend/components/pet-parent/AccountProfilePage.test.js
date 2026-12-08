import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { useAuth } from '@/contexts/AuthContext';
import { formatDateRange } from '@/components/staff/staff-desk';
import { messageTimeLabel } from '@/components/messages/MessageThreadDialog';
import { writeDaycareApiMode } from '@/lib/daycareApiTarget';
import {
  getMyConversation,
  listBookings,
  listCareUpdates,
  listDogs,
  listServices,
  sendMyMessage,
} from '@/lib/daycareApi';
import AccountProfilePage from './AccountProfilePage';

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/lib/daycareApi', () => {
  const actual = jest.requireActual('@/lib/daycareApi');
  return {
    ...actual,
    listDogs: jest.fn(),
    listBookings: jest.fn(),
    listCareUpdates: jest.fn(),
    listServices: jest.fn(),
    getMyConversation: jest.fn(),
    sendMyMessage: jest.fn(),
    updateMyProfile: jest.fn(),
    uploadMyPhoto: jest.fn(),
    deleteMyPhoto: jest.fn(),
    createDog: jest.fn(),
  };
});

jest.mock('@/components/dog-hotel/DogHotelInteriorPage', () => ({
  __esModule: true,
  default: function Interior({ children }) {
    return children;
  },
}));

class MockWebSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.close = jest.fn();
    MockWebSocket.instances.push(this);
  }
}

const parent = {
  id: 4,
  first_name: 'Alex',
  last_name: 'Morgan',
  email: 'alex@example.com',
  phone: '647-555-0136',
  address: '',
  city: 'Toronto',
};

function renderAccount() {
  return render(
    <ThemeProvider theme={createTheme()}>
      <AccountProfilePage />
    </ThemeProvider>,
  );
}

describe('AccountProfilePage', () => {
  const logout = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    MockWebSocket.instances = [];
    global.WebSocket = MockWebSocket;
    listDogs.mockResolvedValue({ ok: true, data: [] });
    listBookings.mockResolvedValue({ ok: true, data: [] });
    listCareUpdates.mockResolvedValue({ ok: true, data: [] });
    listServices.mockResolvedValue({ ok: true, data: [{ id: 1, name: 'Daycare' }] });
    getMyConversation.mockResolvedValue({
      ok: true,
      data: {
        id: 1,
        pet_parent_id: 4,
        email: 'alex@example.com',
        first_name: 'Alex',
        created_at: '2026-10-27T14:00:00Z',
        messages: [],
      },
    });
    sendMyMessage.mockResolvedValue({
      ok: true,
      status: 201,
      data: {
        id: 3,
        body: 'Hello',
        sender_id: 7,
        sender_name: 'Alex M.',
        booking_id: null,
        created_at: '2026-11-11T14:34:00Z',
      },
    });
    useAuth.mockReturnValue({
      token: 'parent-token',
      loading: false,
      logout,
      refreshAuth: jest.fn(),
      user: {
        id: 7,
        isStaff: false,
        firstName: 'Alex',
        lastName: 'Morgan',
        username: 'alex@example.com',
      },
      petParent: parent,
    });
  });

  it('shows the account headings and hides the staff portal for pet parents', async () => {
    renderAccount();
    expect(await screen.findByRole('heading', { name: 'Your account' })).toBeInTheDocument();
    expect(screen.getByText('MY ACCOUNT')).toBeInTheDocument();
    expect(screen.getByText('Manage your details, dogs, and vaccine records.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Parent details' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your dogs' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Book a stay/ })).toHaveAttribute(
      'href',
      '/account/book',
    );
    expect(screen.getByRole('link', { name: /Contact Carrie/ })).toHaveAttribute(
      'href',
      '/contact',
    );
    expect(screen.getByRole('button', { name: 'Messages' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Staff portal' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('alex@example.com');
    expect(screen.getByLabelText('Email')).toBeDisabled();
    await waitFor(() => expect(listDogs).toHaveBeenCalledWith('parent-token'));
  });

  it('shows a staff portal link when the signed-in user is staff', async () => {
    useAuth.mockReturnValue({
      token: 'staff-token',
      loading: false,
      logout,
      refreshAuth: jest.fn(),
      user: { isStaff: true, firstName: 'Chris', username: 'chris' },
      petParent: parent,
    });
    renderAccount();
    expect(await screen.findByRole('link', { name: 'Staff portal' })).toHaveAttribute(
      'href',
      '/staff',
    );
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeInTheDocument();
    expect(screen.getByText('Open the staff portal to manage the daycare.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your dogs' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Parent details' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Book a stay/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/no pet-parent profile/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your stays' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Messages' })).not.toBeInTheDocument();
    expect(listDogs).not.toHaveBeenCalled();
    expect(listBookings).not.toHaveBeenCalled();
  });

  it('shows a stay and its care update without a composer', async () => {
    listDogs.mockResolvedValue({
      ok: true,
      data: [{ id: 3, name: 'Bear', pet_parent_id: 4 }],
    });
    listBookings.mockResolvedValue({
      ok: true,
      data: [
        {
          id: 9,
          status: 'checked_in',
          starts_on: '2026-11-02',
          ends_on: '2026-11-04',
          dogs: [3],
        },
      ],
    });
    listCareUpdates.mockResolvedValue({
      ok: true,
      data: [
        {
          id: 2,
          booking: 9,
          author: 5,
          author_name: 'Chris C.',
          potty: true,
          food: false,
          play: true,
          meds_given: false,
          body: 'Played in the yard',
          created_at: '2026-11-02T18:00:00Z',
        },
      ],
    });
    renderAccount();
    expect(await screen.findByRole('heading', { name: 'Your stays' })).toBeInTheDocument();
    expect(screen.getByText('Checked in')).toBeInTheDocument();
    expect(screen.getByText(formatDateRange('2026-11-02', '2026-11-04'))).toBeInTheDocument();
    expect(screen.getAllByText('Bear').length).toBeGreaterThan(1);
    expect(await screen.findByText('Played in the yard')).toBeInTheDocument();
    expect(screen.getByText(/Chris C\./)).toBeInTheDocument();
    expect(screen.getByText(/Potty yes/)).toBeInTheDocument();
    expect(screen.getByText(/Food no/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save update' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(listCareUpdates).toHaveBeenCalledWith('parent-token', 9);
  });

  it('opens General, hides stay messages, and sends without a booking', async () => {
    const range = formatDateRange('2026-11-02', '2026-11-04');
    listBookings.mockResolvedValue({
      ok: true,
      data: [
        {
          id: 9,
          service_id: 1,
          status: 'completed',
          starts_on: '2026-11-02',
          ends_on: '2026-11-04',
          dogs: [],
        },
      ],
    });
    getMyConversation.mockResolvedValue({
      ok: true,
      data: {
        id: 1,
        pet_parent_id: 4,
        email: 'alex@example.com',
        first_name: 'Alex',
        created_at: '2026-10-27T14:00:00Z',
        messages: [
          {
            id: 4,
            sender_id: 5,
            sender_name: 'Chris C.',
            booking_id: 9,
            body: 'Bear settled in fine.',
            created_at: '2026-11-02T18:05:00Z',
          },
          {
            id: 5,
            sender_id: 7,
            sender_name: 'Alex M.',
            booking_id: null,
            body: 'Thanks',
            created_at: '2026-11-03T12:00:00Z',
          },
        ],
      },
    });
    renderAccount();
    fireEvent.click(await screen.findByRole('button', { name: 'Messages' }));
    const dialog = await screen.findByRole('dialog', { name: 'Messages' });
    const chats = within(dialog).getByRole('navigation', { name: 'Chats' });
    expect(within(chats).getByRole('button', { name: 'General' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(chats).queryByRole('button', { name: 'All' })).not.toBeInTheDocument();
    const transcript = within(dialog).getByTestId('message-transcript');
    expect(await within(transcript).findByText('Thanks')).toBeInTheDocument();
    expect(within(transcript).queryByText('Bear settled in fine.')).not.toBeInTheDocument();
    const own = within(transcript).getByText('Thanks').closest('li');
    expect(own).toHaveAttribute('data-message-side', 'own');
    expect(within(own).queryByText('Alex M.')).not.toBeInTheDocument();
    expect(within(own).getByText(messageTimeLabel('2026-11-03T12:00:00Z'))).toBeInTheDocument();
    const send = within(dialog).getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Message'), { target: { value: '   ' } });
    expect(send).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Message'), { target: { value: 'Hello' } });
    await act(async () => {
      fireEvent.click(send);
    });
    await waitFor(() =>
      expect(sendMyMessage).toHaveBeenCalledWith('parent-token', { body: 'Hello' }),
    );
    expect(within(dialog).getByLabelText('Message')).toHaveValue('');
    const hello = within(transcript).getByText('Hello').closest('li');
    expect(hello).toHaveAttribute('data-message-side', 'own');
    expect(within(chats).getByRole('button', { name: `Daycare, ${range}` })).toBeInTheDocument();
  });

  it('opens that stay, hides general messages, and posts the booking', async () => {
    const range = formatDateRange('2026-11-02', '2026-11-04');
    const cancelled = formatDateRange('2026-10-01', '2026-10-02');
    listDogs.mockResolvedValue({
      ok: true,
      data: [{ id: 3, name: 'Bear', pet_parent_id: 4 }],
    });
    listBookings.mockResolvedValue({
      ok: true,
      data: [
        {
          id: 9,
          service_id: 1,
          status: 'checked_in',
          starts_on: '2026-11-02',
          ends_on: '2026-11-04',
          dogs: [3],
        },
        {
          id: 12,
          service_id: 1,
          status: 'cancelled',
          starts_on: '2026-10-01',
          ends_on: '2026-10-02',
          dogs: [3],
        },
      ],
    });
    getMyConversation.mockResolvedValue({
      ok: true,
      data: {
        id: 1,
        pet_parent_id: 4,
        email: 'alex@example.com',
        first_name: 'Alex',
        created_at: '2026-10-27T14:00:00Z',
        messages: [
          {
            id: 2,
            sender_id: 7,
            sender_name: 'Alex M.',
            booking_id: null,
            body: 'Running late',
            created_at: '2026-11-01T12:00:00Z',
          },
          {
            id: 4,
            sender_id: 5,
            sender_name: 'Chris C.',
            booking_id: 9,
            body: 'Bear settled in fine.',
            created_at: '2026-11-02T18:05:00Z',
          },
        ],
      },
    });
    renderAccount();
    fireEvent.click(await screen.findByRole('button', { name: `Messages for ${range}` }));
    const dialog = await screen.findByRole('dialog', { name: 'Messages' });
    const chats = within(dialog).getByRole('navigation', { name: 'Chats' });
    expect(within(chats).getByRole('button', { name: `Daycare, ${range}` })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const transcript = within(dialog).getByTestId('message-transcript');
    expect(within(transcript).queryByText('Running late')).not.toBeInTheDocument();
    expect(await within(transcript).findByText('Bear settled in fine.')).toBeInTheDocument();
    const incoming = within(transcript).getByText('Bear settled in fine.').closest('li');
    expect(incoming).toHaveAttribute('data-message-side', 'other');
    expect(within(incoming).getByText('Chris C.')).toBeInTheDocument();
    expect(
      within(incoming).getByText(messageTimeLabel('2026-11-02T18:05:00Z')),
    ).toBeInTheDocument();
    expect(
      within(chats).getByRole('button', { name: `Daycare, ${cancelled}` }),
    ).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Message'), {
      target: { value: 'See you at 5' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    });
    await waitFor(() =>
      expect(sendMyMessage).toHaveBeenCalledWith('parent-token', {
        body: 'See you at 5',
        booking_id: 9,
      }),
    );
  });

  it('stores a socket message for another stay until that chat is opened', async () => {
    process.env.NEXT_PUBLIC_DAYCARE_API_SWITCH = '1';
    writeDaycareApiMode('local');
    const range = formatDateRange('2026-11-02', '2026-11-04');
    listBookings.mockResolvedValue({
      ok: true,
      data: [
        {
          id: 9,
          service_id: 1,
          status: 'checked_in',
          starts_on: '2026-11-02',
          ends_on: '2026-11-04',
          dogs: [],
        },
      ],
    });
    renderAccount();
    fireEvent.click(await screen.findByRole('button', { name: 'Messages' }));
    const dialog = await screen.findByRole('dialog', { name: 'Messages' });
    await waitFor(() => expect(MockWebSocket.instances.length).toBeGreaterThan(0));
    const socket = MockWebSocket.instances[0];
    expect(socket.url).toContain('/ws/daycare/conversation/?token=parent-token');
    expect(socket.url).not.toMatch(/inhousecloudsolutions/);
    const created = {
      id: 9,
      sender_id: 5,
      sender_name: 'Chris C.',
      booking_id: 9,
      body: 'From the yard',
      created_at: '2026-11-02T18:05:00Z',
    };
    act(() => {
      socket.onmessage({
        data: JSON.stringify({ type: 'message.created', message: created }),
      });
      socket.onmessage({
        data: JSON.stringify({ type: 'message.created', message: created }),
      });
    });
    const transcript = () => within(dialog).getByTestId('message-transcript');
    expect(within(transcript()).queryByText('From the yard')).not.toBeInTheDocument();
    fireEvent.click(await within(dialog).findByRole('button', { name: `Daycare, ${range}` }));
    expect(within(transcript()).getAllByText('From the yard')).toHaveLength(1);
    expect(within(transcript()).getByText('From the yard').closest('li')).toHaveAttribute(
      'data-message-side',
      'other',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(socket.close).toHaveBeenCalled();
    writeDaycareApiMode('production');
    delete process.env.NEXT_PUBLIC_DAYCARE_API_SWITCH;
  });

  it('shows typing dots for the open chat and announces typing while the draft is not empty', async () => {
    process.env.NEXT_PUBLIC_DAYCARE_API_SWITCH = '1';
    writeDaycareApiMode('local');
    const range = formatDateRange('2026-11-02', '2026-11-04');
    listBookings.mockResolvedValue({
      ok: true,
      data: [
        {
          id: 9,
          service_id: 1,
          status: 'checked_in',
          starts_on: '2026-11-02',
          ends_on: '2026-11-04',
          dogs: [],
        },
      ],
    });
    renderAccount();
    fireEvent.click(await screen.findByRole('button', { name: 'Messages' }));
    const dialog = await screen.findByRole('dialog', { name: 'Messages' });
    await waitFor(() => expect(MockWebSocket.instances.length).toBeGreaterThan(0));
    const socket = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    socket.readyState = 1;
    socket.send = jest.fn();

    act(() => {
      socket.onmessage({
        data: JSON.stringify({
          type: 'typing.changed',
          typing: true,
          chat: 'general',
          sender_id: 5,
          sender_name: 'Chris C.',
        }),
      });
    });
    expect(within(dialog).getByRole('status', { name: 'Chris C. is typing' })).toBeInTheDocument();

    act(() => {
      socket.onmessage({
        data: JSON.stringify({
          type: 'typing.changed',
          typing: true,
          chat: '9',
          sender_id: 5,
          sender_name: 'Chris C.',
        }),
      });
    });
    expect(
      within(dialog).queryByRole('status', { name: 'Chris C. is typing' }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: `Daycare, ${range}` }));
    expect(within(dialog).getByRole('status', { name: 'Chris C. is typing' })).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText('Message'), { target: { value: 'On my way' } });
    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'typing', typing: true, chat: '9' }),
    );
    fireEvent.change(within(dialog).getByLabelText('Message'), { target: { value: '   ' } });
    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'typing', typing: false, chat: '9' }),
    );

    writeDaycareApiMode('production');
    delete process.env.NEXT_PUBLIC_DAYCARE_API_SWITCH;
  });
});
