'use client';

import { useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  OutlinedInput,
  Select,
  TextField,
  Typography,
} from '@mui/material';
import { accentFilledSx, dialogPaperSx, neutralPillSx } from '@/components/staff/site-image-styles';
import { formatDateRange, formatTimestamp } from '@/components/staff/staff-desk';
import {
  formatApiErrors,
  getConversation,
  getMyConversation,
  listBookings,
  listServices,
  sendMyMessage,
  sendStaffMessage,
} from '@/lib/daycareApi';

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

/** Service name plus the stay's date range, for the picker and tagged messages. */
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
  if (bookingId != null && bookingId !== '') payload.booking_id = Number(bookingId);
  return payload;
}

function findBooking(rows, bookingId) {
  if (bookingId == null) return null;
  return rows.find(booking => String(booking.id) === String(bookingId)) || null;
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
  const [messages, setMessages] = useState([]);
  const [loadedBookings, setLoadedBookings] = useState([]);
  const [loadedServices, setLoadedServices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [draft, setDraft] = useState('');
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [threadName, setThreadName] = useState(parentName || '');

  useEffect(() => {
    if (!open) return undefined;
    setDraft('');
    setSelectedBookingId('');
    setSendError(null);
    setThreadName(parentName || '');
    return undefined;
  }, [open, parentName]);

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

  const title =
    audience === 'staff' && (parentName || threadName)
      ? `Messages with ${parentName || threadName}`
      : 'Messages';

  const send = async () => {
    const body = draft.trim();
    if (!body || sending || !token) return;
    const bookingId = fixedBooking ? fixedBooking.id : selectedBookingId;
    setSending(true);
    setSendError(null);
    const res = await requestSend(audience, token, petParentId, messagePayload(body, bookingId));
    if (!res?.ok) {
      setSending(false);
      setSendError(formatApiErrors(res?.data).summary || 'Could not send that message.');
      return;
    }
    const created = res.data && typeof res.data === 'object' ? res.data : null;
    const again = await requestConversation(audience, token, petParentId);
    const reloaded = again?.ok && Array.isArray(again.data?.messages) ? again.data.messages : null;
    setMessages(prev => {
      const withCreated =
        created?.id != null
          ? [...prev.filter(message => message.id !== created.id), created]
          : prev;
      if (reloaded && created?.id != null && reloaded.some(message => message.id === created.id)) {
        return sortMessagesOldest(reloaded);
      }
      return sortMessagesOldest(withCreated);
    });
    setDraft('');
    setSending(false);
  };

  const fixedLabel = fixedBooking ? stayOptionLabel(fixedBooking, loadedServices) : '';

  return (
    <Dialog
      open={open}
      onClose={sending ? undefined : onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="message-thread-title"
      PaperProps={{ sx: dialogPaperSx }}
    >
      <DialogTitle id="message-thread-title" sx={{ fontWeight: 600 }}>
        {title}
      </DialogTitle>
      <DialogContent sx={{ pt: '8px !important' }}>
        {loadError ? (
          <Alert severity="error" sx={{ mb: 2 }}>
            {loadError}
          </Alert>
        ) : null}
        <Box sx={{ maxHeight: 360, overflowY: 'auto' }}>
          {!loading && messages.length === 0 && !loadError ? (
            <Typography sx={{ color: 'text.secondary', fontSize: 14 }}>No messages yet.</Typography>
          ) : null}
          {loading && messages.length === 0 ? (
            <Typography sx={{ color: 'text.secondary', fontSize: 14 }}>
              Loading messages…
            </Typography>
          ) : null}
          <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {messages.map(message => {
              const stay = findBooking(knownBookings, message.booking_id);
              const byline = [
                String(message.sender_name || '').trim(),
                formatTimestamp(message.created_at),
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <Box component="li" key={message.id} sx={{ py: 1 }}>
                  {byline ? <Typography sx={{ fontSize: 13.5 }}>{byline}</Typography> : null}
                  <Typography sx={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>
                    {message.body}
                  </Typography>
                  {message.booking_id != null && stay ? (
                    <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>
                      {stayOptionLabel(stay, loadedServices)}
                    </Typography>
                  ) : null}
                </Box>
              );
            })}
          </Box>
        </Box>

        {fixedBooking ? (
          <Typography sx={{ mt: 2, fontSize: 14 }}>This message is about {fixedLabel}.</Typography>
        ) : (
          <FormControl fullWidth sx={{ mt: 2 }} size="small">
            <InputLabel id="message-stay-label" shrink>
              Stay
            </InputLabel>
            <Select
              labelId="message-stay-label"
              value={selectedBookingId}
              displayEmpty
              input={<OutlinedInput notched label="Stay" />}
              onChange={event => setSelectedBookingId(event.target.value)}
            >
              <MenuItem value="">None</MenuItem>
              {stayChoices.map(booking => (
                <MenuItem key={booking.id} value={String(booking.id)}>
                  {stayOptionLabel(booking, loadedServices)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        <TextField
          label="Message"
          value={draft}
          onChange={event => setDraft(event.target.value)}
          fullWidth
          multiline
          minRows={3}
          disabled={sending}
          sx={{ mt: 2 }}
        />
        {sendError ? (
          <Alert severity="error" sx={{ mt: 1.5 }}>
            {sendError}
          </Alert>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, pt: 1, gap: 1 }}>
        <Button onClick={onClose} disabled={sending} sx={theme => neutralPillSx(theme)}>
          Close
        </Button>
        <Button
          variant="contained"
          onClick={send}
          disabled={sending || loading || !draft.trim()}
          sx={accentFilledSx}
        >
          Send
        </Button>
      </DialogActions>
    </Dialog>
  );
}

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
