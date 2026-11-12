'use client';

import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Alert, Box, Button, ButtonBase, Typography } from '@mui/material';
import ChatOutlinedIcon from '@mui/icons-material/ChatOutlined';
import MessageThreadDialog from '@/components/messages/MessageThreadDialog';
import { listConversations } from '@/lib/daycareApi';
import { DeskSectionHeader, EmptyState, RecordCard, SkeletonRows, stackSx } from './DeskParts';
import { asRecordList, formatTimestamp } from './staff-desk';

export default function DeskMessagesTab({ data }) {
  const { token, bookings, services } = data;
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      const res = await listConversations(token);
      if (cancelled) return;
      const list = asRecordList(res?.data);
      setLoading(false);
      if (!res?.ok || !list) {
        setRows([]);
        setError('Could not load conversations.');
        return;
      }
      setError(null);
      setRows(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  return (
    <Box role="tabpanel" id="desk-messages-panel" aria-labelledby="desk-messages-tab">
      <DeskSectionHeader
        id="staff-messages-heading"
        title="Messages"
        description="One conversation per pet parent."
      />
      {error ? (
        <Alert
          severity="error"
          sx={{ mt: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => setReloadKey(key => key + 1)}>
              Try again
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}
      {loading ? <SkeletonRows /> : null}
      {!loading && !error && rows.length === 0 ? (
        <EmptyState icon={<ChatOutlinedIcon />} title="There are no conversations yet." />
      ) : null}
      {!loading && rows.length > 0 ? (
        <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mt: 2, ...stackSx(1.5) }}>
          {rows.map(row => {
            const name = row.first_name || row.email || 'Pet parent';
            const when = formatTimestamp(row.created_at);
            return (
              <RecordCard component="li" key={row.pet_parent_id || row.id}>
                <ButtonBase
                  onClick={() => setSelected(row)}
                  aria-label={`Open messages with ${name}`}
                  sx={{
                    width: '100%',
                    display: 'block',
                    textAlign: 'left',
                    borderRadius: '12px',
                  }}
                >
                  <Typography sx={{ fontWeight: 700 }}>{name}</Typography>
                  {row.email ? (
                    <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>
                      {row.email}
                    </Typography>
                  ) : null}
                  {when ? (
                    <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{when}</Typography>
                  ) : null}
                </ButtonBase>
              </RecordCard>
            );
          })}
        </Box>
      ) : null}
      {selected ? (
        <MessageThreadDialog
          open
          onClose={() => setSelected(null)}
          token={token}
          audience="staff"
          petParentId={selected.pet_parent_id}
          parentName={selected.first_name || selected.email || ''}
          bookings={bookings}
          services={services}
        />
      ) : null}
    </Box>
  );
}

DeskMessagesTab.propTypes = {
  data: PropTypes.shape({
    token: PropTypes.string,
    bookings: PropTypes.arrayOf(PropTypes.object),
    services: PropTypes.arrayOf(PropTypes.object),
  }).isRequired,
};
