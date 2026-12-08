'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { accentFilledSx, dialogPaperSx } from '@/components/staff/site-image-styles';
import { formatDateRange } from '@/components/staff/staff-desk';
import {
  WEBSITE_ACCENT,
  WEBSITE_INK,
  WEBSITE_PAGE_BACKGROUND,
  WEBSITE_PAGE_BACKGROUND_MUTED,
} from '@/consts/website-theme';
import { useAuth } from '@/contexts/AuthContext';
import {
  daycareConversationSocketUrl,
  formatApiErrors,
  getConversation,
  getMyConversation,
  listBookings,
  listServices,
  sendMyMessage,
  sendStaffMessage,
} from '@/lib/daycareApi';

const GENERAL = 'general';
const SOCKET_BACKOFF_MS = 400;
const SOCKET_BACKOFF_CAP_MS = 5000;
const SOCKET_OPEN = 1;

function chatCanvasFill(theme) {
  if (theme.palette.mode === 'dark') return alpha('#000', 0.18);
  return WEBSITE_PAGE_BACKGROUND;
}

function incomingBubbleFill(theme) {
  if (theme.palette.mode === 'dark') return alpha('#fff', 0.1);
  return WEBSITE_PAGE_BACKGROUND_MUTED;
}

function typingChatKey(chatKey) {
  return chatKey === GENERAL ? GENERAL : String(chatKey);
}

function sendTypingFrame(socket, { typing, chat }) {
  if (!socket || socket.readyState !== SOCKET_OPEN) return;
  try {
    socket.send(JSON.stringify({ type: 'typing', typing: Boolean(typing), chat }));
  } catch {
    // The socket can close between the readyState check and send.
  }
}

/** Tooltip and accessible name for the typing dots. */
export function typingLabel(names) {
  const list = (names || []).map(name => String(name || '').trim()).filter(Boolean);
  if (list.length === 0) return 'Someone is typing';
  if (list.length === 1) return `${list[0]} is typing`;
  if (list.length === 2) return `${list[0]} and ${list[1]} are typing`;
  return `${list.slice(0, -1).join(', ')}, and ${list[list.length - 1]} are typing`;
}

function requestConversation(audience, token, petParentId) {
  if (audience === 'staff') return getConversation(token, petParentId);
  return getMyConversation(token);
}

function requestSend(audience, token, petParentId, payload) {
  if (audience === 'staff') return sendStaffMessage(token, petParentId, payload);
  return sendMyMessage(token, payload);
}

function serviceName(booking, services) {
  const match = (services || []).find(
    service => String(service.id) === String(booking?.service_id),
  );
  if (match?.name) return match.name;
  if (booking?.service_id != null) return `Service ${booking.service_id}`;
  return 'Stay';
}

/** Service name plus the stay's date range, for the drawer. */
export function stayOptionLabel(booking, services) {
  if (!booking) return '';
  const range = formatDateRange(booking.starts_on, booking.ends_on);
  const name = serviceName(booking, services);
  return range ? `${name}, ${range}` : name;
}

function bookingsForPicker(rows, { audience, petParentId }) {
  const list = Array.isArray(rows) ? rows : [];
  const mine =
    audience === 'staff' && petParentId != null
      ? list.filter(booking => String(booking.pet_parent_id) === String(petParentId))
      : list;
  return [...mine].sort(
    (a, b) => String(b.starts_on).localeCompare(String(a.starts_on)) || Number(b.id) - Number(a.id),
  );
}

function sortMessagesOldest(messages) {
  return [...messages].sort((a, b) => {
    const byTime = String(a.created_at).localeCompare(String(b.created_at));
    if (byTime !== 0) return byTime;
    return Number(a.id) - Number(b.id);
  });
}

function messagePayload(body, bookingId) {
  const payload = { body };
  if (bookingId != null && bookingId !== '' && bookingId !== GENERAL) {
    payload.booking_id = Number(bookingId);
  }
  return payload;
}

function findBooking(rows, bookingId) {
  if (bookingId == null || bookingId === GENERAL) return null;
  return rows.find(booking => String(booking.id) === String(bookingId)) || null;
}

function isGeneralMessage(message) {
  return message?.booking_id == null || message.booking_id === '';
}

function sameCalendarDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Clock time under a bubble. The day is a separate divider. */
export function messageTimeLabel(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString(undefined, { timeStyle: 'short' });
}

function messageDayLabel(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const today = new Date();
  if (sameCalendarDay(date, today)) return 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (sameCalendarDay(date, yesterday)) return 'Yesterday';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function calendarDayKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** General is untagged messages. A stay chat is only that booking_id. */
export function messagesInChat(messages, chatKey) {
  const list = Array.isArray(messages) ? messages : [];
  if (chatKey === GENERAL) return list.filter(isGeneralMessage);
  return list.filter(message => String(message.booking_id) === String(chatKey));
}

function latestInChat(messages, chatKey) {
  const list = messagesInChat(messages, chatKey);
  return list.length ? list[list.length - 1] : null;
}

/**
 * Given name plus family initial, matching API sender_name ("Alex Morgan" → "Alex M.").
 * @param {object|null|undefined} user
 */
function signedInSenderName(user) {
  const first = String(user?.firstName || user?.first_name || '').trim();
  const last = String(user?.lastName || user?.last_name || '').trim();
  if (!first) return '';
  if (!last) return first;
  return `${first} ${last[0].toUpperCase()}.`;
}

/**
 * Own bubble when message.sender_id matches the signed-in user id.
 * GET /api/auth/me/ omits a numeric id today. When that id is missing, fall
 * back to sender_name versus the given-name + family-initial label. That name
 * check is only a last resort.
 * @param {object} message
 * @param {object|null|undefined} user
 */
export function messageIsOwn(message, user) {
  const userId = user?.id ?? user?.pk;
  if (userId != null && userId !== '') {
    return message?.sender_id != null && String(message.sender_id) === String(userId);
  }
  const expected = signedInSenderName(user);
  if (!expected) return false;
  return String(message?.sender_name || '').trim() === expected;
}

function mergeMessage(messages, created) {
  if (created?.id == null) return messages;
  const without = messages.filter(message => message.id !== created.id);
  return sortMessagesOldest([...without, created]);
}

export default function MessageThreadDialog({
  open,
  onClose,
  token,
  audience,
  petParentId,
  parentName,
  fixedBooking,
  bookings,
  services,
}) {
  const { user } = useAuth() || {};
  const userRef = useRef(user);
  userRef.current = user;
  const socketRef = useRef(null);
  const typingRef = useRef({ chat: null, typing: false });
  const [typers, setTypers] = useState([]);
  const openingChat = fixedBooking?.id != null ? String(fixedBooking.id) : GENERAL;
  const [messages, setMessages] = useState([]);
  const [loadedBookings, setLoadedBookings] = useState([]);
  const [loadedServices, setLoadedServices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [draft, setDraft] = useState('');
  const [activeChat, setActiveChat] = useState(openingChat);
  const [phoneList, setPhoneList] = useState(openingChat === GENERAL);
  const phoneLayout = useMediaQuery(theme => theme.breakpoints.down('md'), { noSsr: true });
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [threadName, setThreadName] = useState(parentName || '');
  const transcriptRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setDraft('');
    setActiveChat(openingChat);
    setPhoneList(openingChat === GENERAL);
    setSendError(null);
    setThreadName(parentName || '');
    return undefined;
  }, [open, openingChat, parentName]);

  useEffect(() => {
    if (!open || !token) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      const [conversationRes, bookingRes, serviceRes] = await Promise.all([
        requestConversation(audience, token, petParentId),
        bookings
          ? Promise.resolve({ ok: true, data: bookings })
          : listBookings(token, audience === 'staff' && petParentId != null ? { petParentId } : {}),
        services
          ? Promise.resolve({ ok: true, data: services })
          : listServices(token, audience === 'staff' ? { all: true } : {}),
      ]);
      if (cancelled) return;
      const conversation =
        conversationRes?.ok && conversationRes.data && typeof conversationRes.data === 'object'
          ? conversationRes.data
          : null;
      if (!conversation || !Array.isArray(conversation.messages)) {
        setMessages([]);
        setLoadError('Could not load messages.');
      } else {
        setMessages(sortMessagesOldest(conversation.messages));
        setLoadError(null);
        if (conversation.first_name) setThreadName(conversation.first_name);
      }
      setLoadedBookings(Array.isArray(bookingRes?.data) ? bookingRes.data : []);
      setLoadedServices(Array.isArray(serviceRes?.data) ? serviceRes.data : []);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, token, audience, petParentId, bookings, services]);

  useEffect(() => {
    if (!open || !token) return undefined;
    const url = daycareConversationSocketUrl({ audience, petParentId, token });
    if (!url || typeof WebSocket === 'undefined') return undefined;

    let stopped = false;
    let socket = null;
    let timer = null;
    let attempt = 0;

    const applyTyping = payload => {
      const senderId = payload?.sender_id;
      const chat = String(payload?.chat || '');
      const chatOk = chat === GENERAL || /^[1-9]\d*$/.test(chat);
      if (senderId == null || senderId === '' || !chatOk) return;
      if (
        messageIsOwn({ sender_id: senderId, sender_name: payload.sender_name }, userRef.current)
      ) {
        return;
      }
      setTypers(prev => {
        const without = prev.filter(row => String(row.sender_id) !== String(senderId));
        if (!payload.typing) return without;
        return [
          ...without,
          {
            sender_id: senderId,
            sender_name: String(payload.sender_name || '').trim(),
            chat,
          },
        ];
      });
    };

    let schedule;

    const connect = () => {
      if (stopped) return;
      let next;
      try {
        next = new WebSocket(url);
      } catch {
        schedule();
        return;
      }
      socket = next;
      socketRef.current = next;
      next.onmessage = event => {
        let payload = null;
        try {
          payload = JSON.parse(event.data);
        } catch {
          payload = null;
        }
        if (payload?.type === 'typing.changed') {
          applyTyping(payload);
          return;
        }
        const created = payload?.type === 'message.created' ? payload.message : null;
        if (created?.id == null) return;
        setMessages(prev => mergeMessage(prev, created));
      };
      next.onopen = () => {
        attempt = 0;
        const { current } = typingRef;
        if (current.typing && current.chat) sendTypingFrame(next, current);
      };
      next.onclose = () => {
        if (stopped) return;
        schedule();
      };
    };

    schedule = () => {
      attempt += 1;
      const delay = Math.min(
        SOCKET_BACKOFF_MS * 2 ** Math.min(attempt - 1, 4),
        SOCKET_BACKOFF_CAP_MS,
      );
      timer = setTimeout(connect, delay);
    };

    connect();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      const { current } = typingRef;
      if (socket && current.typing && current.chat) {
        sendTypingFrame(socket, { typing: false, chat: current.chat });
        typingRef.current = { ...current, typing: false };
      }
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [open, token, audience, petParentId]);

  useEffect(() => {
    if (!open) {
      const prev = typingRef.current;
      if (prev.typing && prev.chat) {
        sendTypingFrame(socketRef.current, { typing: false, chat: prev.chat });
      }
      typingRef.current = { chat: null, typing: false };
      setTypers([]);
      return;
    }
    const chat = typingChatKey(activeChat);
    const typing = draft.trim().length > 0;
    const prev = typingRef.current;
    if (prev.chat === chat && prev.typing === typing) return;
    if (prev.typing && prev.chat && prev.chat !== chat) {
      sendTypingFrame(socketRef.current, { typing: false, chat: prev.chat });
    }
    if (typing || (prev.typing && prev.chat === chat)) {
      sendTypingFrame(socketRef.current, { typing, chat });
    }
    typingRef.current = { chat, typing };
  }, [open, draft, activeChat]);

  const stayChoices = useMemo(
    () => bookingsForPicker(loadedBookings, { audience, petParentId }),
    [loadedBookings, audience, petParentId],
  );

  const knownBookings = useMemo(() => {
    const rows = [...stayChoices];
    if (fixedBooking && !rows.some(booking => String(booking.id) === String(fixedBooking.id))) {
      rows.push(fixedBooking);
    }
    return rows;
  }, [stayChoices, fixedBooking]);

  const visibleMessages = useMemo(
    () => messagesInChat(messages, activeChat),
    [messages, activeChat],
  );

  useEffect(() => {
    const node = transcriptRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [visibleMessages, activeChat, open]);

  const title =
    audience === 'staff' && (parentName || threadName)
      ? `Messages with ${parentName || threadName}`
      : 'Messages';

  const activeBooking = findBooking(knownBookings, activeChat);
  const activeLabel =
    activeChat === GENERAL ? 'General' : stayOptionLabel(activeBooking, loadedServices) || 'Stay';
  const phoneTitle =
    activeChat === GENERAL ? 'General' : serviceName(activeBooking, loadedServices);
  const typingHere = typers.filter(row => row.chat === typingChatKey(activeChat));
  const typingText =
    typingHere.length > 0 ? typingLabel(typingHere.map(row => row.sender_name)) : '';

  const selectChat = chatKey => {
    setActiveChat(chatKey);
    setPhoneList(false);
    setSendError(null);
  };

  const showList = !phoneLayout || phoneList;
  const showThread = !phoneLayout || !phoneList;
  const phoneThread = phoneLayout && !phoneList;
  const generalLatest = latestInChat(messages, GENERAL);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending || !token) return;
    setSending(true);
    setSendError(null);
    const res = await requestSend(
      audience,
      token,
      petParentId,
      messagePayload(body, activeChat === GENERAL ? '' : activeChat),
    );
    if (!res?.ok) {
      setSending(false);
      setSendError(formatApiErrors(res?.data).summary || 'Could not send that message.');
      return;
    }
    const created = res.data && typeof res.data === 'object' ? res.data : null;
    const again = await requestConversation(audience, token, petParentId);
    const reloaded = again?.ok && Array.isArray(again.data?.messages) ? again.data.messages : null;
    setMessages(prev => {
      if (reloaded && created?.id != null && reloaded.some(message => message.id === created.id)) {
        return sortMessagesOldest(reloaded);
      }
      return mergeMessage(prev, created);
    });
    setDraft('');
    setSending(false);
  };

  const onDraftKeyDown = event => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <Dialog
      open={open}
      onClose={sending ? undefined : onClose}
      fullWidth
      maxWidth={false}
      aria-labelledby="message-thread-title"
      sx={{
        // Pin the card to the top so the bottom edge stays above the API chip
        // (fixed, above the mobile tab bar) instead of centering under it.
        '& .MuiDialog-container': { alignItems: 'flex-start' },
      }}
      PaperProps={{
        sx: {
          ...dialogPaperSx,
          width: {
            xs: 'min(760px, calc(100vw - 24px))',
            md: 'min(880px, calc(100vw - 32px))',
            lg: 'min(1080px, calc(100vw - 64px))',
          },
          maxWidth: { xs: 'calc(100vw - 24px)', md: 'calc(100vw - 32px)', lg: 1080 },
          mt: 1.5,
          mb: { xs: 'calc(128px + env(safe-area-inset-bottom, 0px))', md: 3, lg: 4 },
          height: {
            xs: 'calc(100dvh - 152px - env(safe-area-inset-bottom, 0px))',
            md: 'min(720px, calc(100dvh - 48px))',
            lg: 'min(760px, calc(100dvh - 64px))',
          },
          maxHeight: {
            xs: 'calc(100dvh - 152px - env(safe-area-inset-bottom, 0px))',
            md: 'min(720px, calc(100dvh - 48px))',
            lg: 'min(760px, calc(100dvh - 64px))',
          },
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        },
      }}
    >
      <DialogTitle
        id="message-thread-title"
        sx={{
          fontWeight: 700,
          fontSize: phoneThread ? 20 : { xs: 22, lg: 26 },
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          pr: 1,
          pl: phoneThread ? 1 : 2.5,
          borderBottom: '1px solid',
          borderColor: theme =>
            theme.palette.mode === 'dark' ? alpha('#fff', 0.12) : alpha(WEBSITE_INK, 0.1),
        }}
      >
        {phoneThread ? (
          <IconButton
            aria-label="Back to chats"
            onClick={() => setPhoneList(true)}
            disabled={sending}
            size="small"
          >
            <ArrowBackIcon />
          </IconButton>
        ) : null}
        <Box
          component="span"
          sx={{
            flex: 1,
            textAlign: phoneThread ? 'center' : 'left',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {phoneThread ? phoneTitle : title}
        </Box>
        <IconButton aria-label="Close" onClick={onClose} disabled={sending} size="small">
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent
        sx={{
          pt: '0 !important',
          pb: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          flex: '1 1 auto',
        }}
      >
        {loadError ? (
          <Alert severity="error" sx={{ mb: 1 }}>
            {loadError}
          </Alert>
        ) : null}
        <Box sx={{ display: 'flex', flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }}>
          <Box
            component="nav"
            id="message-chat-drawer"
            aria-label="Chats"
            sx={theme => ({
              display: showList ? 'flex' : 'none',
              flexDirection: 'column',
              width: phoneLayout ? '100%' : { md: 280, lg: 320 },
              flexShrink: 0,
              overflowY: 'auto',
              borderRight: phoneLayout ? 'none' : '1px solid',
              borderColor:
                theme.palette.mode === 'dark' ? alpha('#fff', 0.12) : alpha(WEBSITE_INK, 0.1),
              px: phoneLayout ? 0.5 : 1.25,
              py: 1.25,
            })}
          >
            <PhoneChatRow
              label="General"
              title="General"
              detail={generalLatest?.body || 'No messages yet.'}
              time={generalLatest ? messageTimeLabel(generalLatest.created_at) : ''}
              selected={activeChat === GENERAL}
              icon={<ChatBubbleOutlineIcon sx={{ fontSize: 22 }} />}
              onSelect={() => selectChat(GENERAL)}
            />
            {stayChoices.map(booking => (
              <PhoneChatRow
                key={booking.id}
                label={stayOptionLabel(booking, loadedServices)}
                title={serviceName(booking, loadedServices)}
                detail={formatDateRange(booking.starts_on, booking.ends_on)}
                selected={String(activeChat) === String(booking.id)}
                icon={<CalendarMonthOutlinedIcon sx={{ fontSize: 22 }} />}
                onSelect={() => selectChat(String(booking.id))}
              />
            ))}
          </Box>
          <Box
            sx={theme => ({
              display: showThread ? 'flex' : 'none',
              flexDirection: 'column',
              flex: '1 1 auto',
              minWidth: 0,
              minHeight: 0,
              bgcolor: phoneLayout ? 'transparent' : chatCanvasFill(theme),
              px: phoneLayout ? 0 : { md: 2, lg: 2.5 },
              pt: phoneLayout ? 0 : 2,
            })}
          >
            {phoneLayout ? null : (
              <Typography
                component="h3"
                sx={{ fontSize: { md: 22, lg: 28 }, fontWeight: 700, lineHeight: 1.2, mb: 1.5 }}
              >
                {phoneTitle}
              </Typography>
            )}
            <Box
              ref={transcriptRef}
              data-testid="message-transcript"
              aria-label={activeLabel}
              sx={theme => ({
                flex: '1 1 auto',
                overflowY: 'auto',
                px: phoneLayout ? 1.25 : 0.25,
                py: phoneLayout ? 1.25 : 0.5,
                minHeight: 0,
                bgcolor: phoneLayout ? chatCanvasFill(theme) : 'transparent',
                borderRadius: phoneLayout ? '16px' : 0,
              })}
            >
              {!loading && visibleMessages.length === 0 && !loadError ? (
                <Typography sx={{ color: 'text.secondary', fontSize: 14 }}>
                  No messages yet.
                </Typography>
              ) : null}
              {loading && messages.length === 0 ? (
                <Typography sx={{ color: 'text.secondary', fontSize: 14 }}>
                  Loading messages…
                </Typography>
              ) : null}
              <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
                {visibleMessages.map((message, index) => {
                  const previous = visibleMessages[index - 1];
                  const dayKey = calendarDayKey(message.created_at);
                  const showDay = !previous || calendarDayKey(previous.created_at) !== dayKey;
                  const own = messageIsOwn(message, user);
                  const showSender =
                    !own && (showDay || String(previous?.sender_id) !== String(message.sender_id));
                  return (
                    <Fragment key={message.id}>
                      {showDay ? <DayDivider label={messageDayLabel(message.created_at)} /> : null}
                      <MessageBubble
                        message={message}
                        own={own}
                        showSender={showSender}
                        grouped={!showDay}
                      />
                    </Fragment>
                  );
                })}
              </Box>
            </Box>
            {typingText ? <TypingIndicator label={typingText} /> : null}
            <Box
              sx={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: 1,
                pt: typingText ? 0.75 : 1.25,
                pb: phoneLayout ? 1.5 : 2,
                px: phoneLayout ? 0.25 : 0,
              }}
            >
              <TextField
                placeholder="Message"
                value={draft}
                onChange={event => setDraft(event.target.value)}
                onKeyDown={onDraftKeyDown}
                fullWidth
                multiline
                minRows={1}
                maxRows={4}
                disabled={sending}
                inputProps={{ 'aria-label': 'Message' }}
                sx={theme => ({
                  '& .MuiOutlinedInput-root': {
                    borderRadius: '22px',
                    bgcolor: theme.palette.mode === 'dark' ? alpha('#fff', 0.04) : '#fff',
                    alignItems: 'center',
                  },
                })}
              />
              <Button
                variant="contained"
                onClick={send}
                disabled={sending || loading || !draft.trim()}
                sx={{
                  ...accentFilledSx,
                  flexShrink: 0,
                  minWidth: { xs: 76, lg: 92 },
                  height: 44,
                  borderRadius: '22px',
                  mb: 0.25,
                }}
              >
                Send
              </Button>
            </Box>
            {sendError ? (
              <Alert severity="error" sx={{ mb: 2 }}>
                {sendError}
              </Alert>
            ) : null}
          </Box>
        </Box>
      </DialogContent>
    </Dialog>
  );
}

function PhoneChatRow({ label, title, detail, time, selected, icon, onSelect }) {
  return (
    <Button
      type="button"
      onClick={onSelect}
      aria-label={label || title}
      aria-pressed={selected}
      sx={{
        width: '100%',
        minWidth: 0,
        justifyContent: 'flex-start',
        textAlign: 'left',
        textTransform: 'none',
        color: 'text.primary',
        borderRadius: '16px',
        px: 1.25,
        py: 1.15,
        mb: 0.5,
        bgcolor: selected ? alpha(WEBSITE_ACCENT, 0.22) : 'transparent',
        '&:hover': { bgcolor: alpha(WEBSITE_ACCENT, selected ? 0.3 : 0.1) },
      }}
    >
      <Box
        sx={{
          width: 42,
          height: 42,
          borderRadius: '14px',
          flexShrink: 0,
          mr: 1.5,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: alpha(WEBSITE_ACCENT, 0.16),
          color: WEBSITE_INK,
        }}
      >
        {icon}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
          <Typography sx={{ fontWeight: 700, fontSize: 16, lineHeight: 1.2 }} noWrap>
            {title}
          </Typography>
          {time ? (
            <Typography sx={{ ml: 'auto', fontSize: 12, color: 'text.secondary', flexShrink: 0 }}>
              {time}
            </Typography>
          ) : null}
        </Box>
        {detail ? (
          <Typography
            sx={{ fontSize: 13, color: 'text.secondary', lineHeight: 1.3, mt: 0.25 }}
            noWrap
          >
            {detail}
          </Typography>
        ) : null}
      </Box>
      <ChevronRightIcon sx={{ color: 'text.secondary', ml: 0.5, flexShrink: 0 }} />
    </Button>
  );
}

PhoneChatRow.propTypes = {
  label: PropTypes.string,
  title: PropTypes.string.isRequired,
  detail: PropTypes.string,
  time: PropTypes.string,
  selected: PropTypes.bool.isRequired,
  icon: PropTypes.node.isRequired,
  onSelect: PropTypes.func.isRequired,
};

function TypingIndicator({ label }) {
  return (
    <Tooltip title={label}>
      <Box
        role="status"
        aria-label={label}
        sx={theme => ({
          display: 'flex',
          alignItems: 'center',
          gap: 0.6,
          alignSelf: 'flex-start',
          mt: 1,
          ml: 1.25,
          px: 1.4,
          py: 1,
          borderRadius: '18px',
          bgcolor:
            theme.palette.mode === 'dark' ? alpha('#fff', 0.1) : WEBSITE_PAGE_BACKGROUND_MUTED,
          '@keyframes typing-dot': {
            '0%, 80%, 100%': { opacity: 0.25, transform: 'translateY(0)' },
            '40%': { opacity: 1, transform: 'translateY(-3px)' },
          },
        })}
      >
        {[0, 1, 2].map(index => (
          <Box
            key={index}
            sx={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              bgcolor: 'text.secondary',
              animation: 'typing-dot 1.1s infinite ease-in-out',
              animationDelay: `${index * 0.15}s`,
              '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0.7 },
            }}
          />
        ))}
      </Box>
    </Tooltip>
  );
}

TypingIndicator.propTypes = {
  label: PropTypes.string.isRequired,
};

function DayDivider({ label }) {
  if (!label) return null;
  return (
    <Box component="li" sx={{ display: 'flex', justifyContent: 'center', my: 1.25 }}>
      <Typography
        sx={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: 0.3,
          color: 'text.secondary',
          px: 1.25,
          py: 0.35,
          borderRadius: 999,
          bgcolor: theme =>
            theme.palette.mode === 'dark' ? alpha('#fff', 0.08) : alpha(WEBSITE_INK, 0.06),
        }}
      >
        {label}
      </Typography>
    </Box>
  );
}

DayDivider.propTypes = {
  label: PropTypes.string,
};

function MessageBubble({ message, own, showSender, grouped }) {
  const when = messageTimeLabel(message.created_at);
  const sender = String(message.sender_name || '').trim();
  return (
    <Box
      component="li"
      data-message-side={own ? 'own' : 'other'}
      sx={{
        display: 'flex',
        justifyContent: own ? 'flex-end' : 'flex-start',
        mb: grouped ? 0.6 : 1.1,
      }}
    >
      <Box sx={{ maxWidth: '78%', minWidth: 0 }}>
        {showSender && sender ? (
          <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.25, px: 0.5 }}>
            {sender}
          </Typography>
        ) : null}
        <Box
          sx={theme => ({
            px: 1.6,
            py: 1,
            borderRadius: own ? '18px 18px 6px 18px' : '18px 18px 18px 6px',
            bgcolor: own ? WEBSITE_ACCENT : incomingBubbleFill(theme),
            color: own || theme.palette.mode !== 'dark' ? WEBSITE_INK : WEBSITE_PAGE_BACKGROUND,
          })}
        >
          <Typography
            sx={{ fontSize: 15, whiteSpace: 'pre-wrap', lineHeight: 1.4, color: 'inherit' }}
          >
            {message.body}
          </Typography>
        </Box>
        {when ? (
          <Typography
            sx={{
              fontSize: 11,
              color: 'text.secondary',
              mt: 0.35,
              px: 0.5,
              textAlign: own ? 'right' : 'left',
            }}
          >
            {when}
          </Typography>
        ) : null}
      </Box>
    </Box>
  );
}

MessageBubble.propTypes = {
  message: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    sender_id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    sender_name: PropTypes.string,
    body: PropTypes.string,
    created_at: PropTypes.string,
  }).isRequired,
  own: PropTypes.bool.isRequired,
  showSender: PropTypes.bool.isRequired,
  grouped: PropTypes.bool.isRequired,
};

MessageThreadDialog.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  token: PropTypes.string,
  audience: PropTypes.oneOf(['parent', 'staff']).isRequired,
  petParentId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  parentName: PropTypes.string,
  fixedBooking: PropTypes.object,
  bookings: PropTypes.arrayOf(PropTypes.object),
  services: PropTypes.arrayOf(PropTypes.object),
};
