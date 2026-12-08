import {
  createCareUpdate,
  createSiteImage,
  deleteSiteImage,
  fetchBookingPreview,
  daycareConversationSocketUrl,
  getConversation,
  getMyConversation,
  listCareUpdates,
  listConversations,
  listServices,
  listSiteImages,
  replaceSiteImage,
  sendMyMessage,
  sendStaffMessage,
  updateSiteImage,
} from './daycareApi';
import { writeDaycareApiMode } from './daycareApiTarget';

describe('site image client', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '[]',
    });
  });

  it('lists a placement with the slash before the query and no token', async () => {
    await listSiteImages('home_slide');
    expect(fetch).toHaveBeenCalledWith(
      '/daycare-api/daycare/site-images/?placement=home_slide',
      expect.objectContaining({ method: 'GET', credentials: 'omit' }),
    );
    const [, options] = fetch.mock.calls[0];
    expect(options.headers.Authorization).toBeUndefined();
  });

  it('posts file, alt, and placement as multipart with the staff token', async () => {
    const file = new File(['x'], 'dog.jpg', { type: 'image/jpeg' });
    await createSiteImage('tok', { file, alt: 'Dog', placement: 'gallery' });
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('/daycare-api/daycare/site-images');
    expect(options.method).toBe('POST');
    expect(options.headers.Authorization).toBe('Token tok');
    expect(options.headers['Content-Type']).toBeUndefined();
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.body.get('alt')).toBe('Dog');
    expect(options.body.get('placement')).toBe('gallery');
    expect(options.body.get('file').name).toBe('dog.jpg');
  });

  it('posts only the file when replacing a photo', async () => {
    const file = new File(['x'], 'dog.jpg', { type: 'image/jpeg' });
    await replaceSiteImage('tok', 4, file);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('/daycare-api/daycare/site-images/4/photo');
    expect(options.method).toBe('POST');
    expect(options.headers.Authorization).toBe('Token tok');
    expect(options.headers['Content-Type']).toBeUndefined();
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.body.get('file').name).toBe('dog.jpg');
    expect(options.body.get('alt')).toBeNull();
    expect(options.body.get('placement')).toBeNull();
  });

  it('asks for every service when staff include hidden ones', async () => {
    await listServices('tok');
    await listServices('tok', { all: true });
    expect(fetch.mock.calls[0][0]).toBe('/daycare-api/daycare/services/');
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Token tok');
    expect(fetch.mock.calls[1][0]).toBe('/daycare-api/daycare/services/?all=1');
  });

  it('loads a booking preview as HTML with the token only in the header', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => '<html><body>Invoice</body></html>',
    });
    const res = await fetchBookingPreview('staff-token', 10, 'invoice');
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('/daycare-api/daycare/bookings/10/previews/invoice');
    expect(url).not.toContain('staff-token');
    expect(options.method).toBe('GET');
    expect(options.credentials).toBe('omit');
    expect(options.headers.Authorization).toBe('Token staff-token');
    expect(res).toEqual({
      ok: true,
      status: 200,
      data: '<html><body>Invoice</body></html>',
    });
  });

  it('lists and creates care updates on the booking path', async () => {
    await listCareUpdates('tok', 10);
    await createCareUpdate('tok', 10, {
      potty: false,
      food: true,
      play: false,
      meds_given: false,
      body: 'Ate dinner',
    });
    expect(fetch.mock.calls[0][0]).toBe('/daycare-api/daycare/bookings/10/care-updates/');
    expect(fetch.mock.calls[0][1].method).toBe('GET');
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Token tok');
    expect(fetch.mock.calls[1][0]).toBe('/daycare-api/daycare/bookings/10/care-updates/');
    expect(fetch.mock.calls[1][1].method).toBe('POST');
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      potty: false,
      food: true,
      play: false,
      meds_given: false,
      body: 'Ate dinner',
    });
  });

  it('reads and sends messages on the pet-parent and staff paths', async () => {
    await getMyConversation('parent-token');
    await sendMyMessage('parent-token', { body: 'What time?' });
    await listConversations('staff-token');
    await getConversation('staff-token', 4);
    await sendStaffMessage('staff-token', 4, { body: 'Pickup is 5pm.', booking_id: 10 });

    expect(fetch.mock.calls[0][0]).toBe('/daycare-api/daycare/conversation/');
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Token parent-token');
    expect(fetch.mock.calls[1][0]).toBe('/daycare-api/daycare/messages/');
    expect(fetch.mock.calls[1][1].method).toBe('POST');
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ body: 'What time?' });
    expect(fetch.mock.calls[2][0]).toBe('/daycare-api/daycare/conversations/');
    expect(fetch.mock.calls[2][1].headers.Authorization).toBe('Token staff-token');
    expect(fetch.mock.calls[3][0]).toBe('/daycare-api/daycare/conversations/4/');
    expect(fetch.mock.calls[4][0]).toBe('/daycare-api/daycare/conversations/4/messages/');
    expect(JSON.parse(fetch.mock.calls[4][1].body)).toEqual({
      body: 'Pickup is 5pm.',
      booking_id: 10,
    });
  });

  it('builds a same-origin socket URL only when the chip is Local', () => {
    process.env.NEXT_PUBLIC_DAYCARE_API_SWITCH = '1';
    writeDaycareApiMode('local');
    expect(
      daycareConversationSocketUrl({ audience: 'parent', token: 'parent-token' }),
    ).toBe('ws://localhost/ws/daycare/conversation/?token=parent-token');
    expect(
      daycareConversationSocketUrl({ audience: 'staff', petParentId: 4, token: 'staff-token' }),
    ).toBe('ws://localhost/ws/daycare/conversations/4/?token=staff-token');
    expect(daycareConversationSocketUrl({ audience: 'staff', token: 'staff-token' })).toBeNull();
    writeDaycareApiMode('production');
    expect(daycareConversationSocketUrl({ audience: 'parent', token: 'parent-token' })).toBeNull();
    delete process.env.NEXT_PUBLIC_DAYCARE_API_SWITCH;
  });

  it('sends the local API header when the chip is set to Local', async () => {
    process.env.NEXT_PUBLIC_DAYCARE_API_SWITCH = '1';
    writeDaycareApiMode('local');
    await listCareUpdates('tok', 10);
    expect(fetch.mock.calls[0][1].headers['x-daycare-api-mode']).toBe('local');
    writeDaycareApiMode('production');
    delete process.env.NEXT_PUBLIC_DAYCARE_API_SWITCH;
  });

  it('patches alt and sort order, and deletes by id', async () => {
    await updateSiteImage('tok', 4, { alt: 'Dog', sort_order: 1 });
    await deleteSiteImage('tok', 4);
    expect(fetch.mock.calls[0][0]).toBe('/daycare-api/daycare/site-images/4/');
    expect(fetch.mock.calls[0][1].method).toBe('PATCH');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ alt: 'Dog', sort_order: 1 });
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Token tok');
    expect(fetch.mock.calls[1][0]).toBe('/daycare-api/daycare/site-images/4/');
    expect(fetch.mock.calls[1][1].method).toBe('DELETE');
  });
});
