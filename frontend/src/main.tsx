import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Check, Copy, ShoppingBasket, UserRound, X } from 'lucide-react';
import { MarkdownText } from './MarkdownText.js';
import { VoiceComposer } from './VoiceComposer.js';
import './style.css';

const api = import.meta.env.VITE_API_URL || 'http://localhost:3001';
type Dish = { id: string; name: string; price: number; spiceLevel: number; etaMinutes: number; vegType?: string; jainFriendly?: boolean; allergens?: string[]; rating?: number };
type Restaurant = { id: string; name: string; cuisine: string; rating: number; dishes: Dish[] };
type Cart = { restaurant: { name: string } | null; items: { dish_id: string; name: string; price: number; quantity: number }[]; total: number };
type Preview = { confirmation_id: string; total: number; eta_minutes: number; expires_at: string; requires_second_confirmation: boolean; items: { name: string; quantity: number; unit_price: number }[] };
type Order = { id: string; status: string; total: number; createdAt?: string; restaurant?: { name: string } | null; items?: { dishId?: string; name: string; quantity: number; price: number }[] };
type HistoryOrder = Order & { createdAt: string; restaurant: { name: string } };
type Group = { restaurant: { id: string; name: string; city: string }; items: { dish_id: string; name: string; price: number; quantity: number; member: string }[]; total: number; expires_at: string; can_checkout: boolean };
const orderStages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
function statusLabel(status: string) { return ({ PLACED: 'Placed', ACCEPTED: 'Accepted', PREPARING: 'Preparing', OUT_FOR_DELIVERY: 'Out for delivery', DELIVERED: 'Delivered', CANCELLED: 'Cancelled' } as Record<string, string>)[status] ?? status; }
function toolLabel(name: string) { return ({ search_restaurants: 'Finding matching dishes', get_menu: 'Checking the menu', add_to_cart: 'Updating your cart', addtocart: 'Updating your cart', view_cart: 'Checking your cart', preview_order: 'Preparing your order review', place_order: 'Confirming your order', track_order: 'Checking delivery updates', cancel_order: 'Updating your order' } as Record<string, string>)[name] ?? 'Working on your request'; }
function toolName(part: string) { return part.match(/^\[Tool: ([^\]]+)\]$/)?.[1] ?? ''; }
function formatDate(value: string) { return new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }); }
function dietLabel(value: string) { return ({ veg: 'Vegetarian', vegetarian: 'Vegetarian', nonveg: 'Non-vegetarian', 'non-veg': 'Non-vegetarian', eggetarian: 'Eggetarian', egg: 'Eggetarian', jain: 'Jain-friendly' } as Record<string, string>)[value.toLowerCase()] ?? value.charAt(0).toUpperCase() + value.slice(1); }
function App() {
  const [token, setToken] = useState(localStorage.getItem('twiggy_token') || '');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [city, setCity] = useState('Bengaluru'); const [diet, setDiet] = useState('veg');
  const [budget, setBudget] = useState(500); const [allergens, setAllergens] = useState('');
  const [registering, setRegistering] = useState(false); const [query, setQuery] = useState('');
  const [visibleRestaurants, setVisibleRestaurants] = useState(8); const [profileNotice, setProfileNotice] = useState(''); const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [suggestionPeriod, setSuggestionPeriod] = useState('');
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]); const [error, setError] = useState('');
  const dishResultsRef = useRef<HTMLDivElement>(null);
  const [discoveryStatus, setDiscoveryStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle'); const [discoveryError, setDiscoveryError] = useState('');
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartStatus, setCartStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle'); const [cartError, setCartError] = useState(''); const [cartActionError, setCartActionError] = useState('');
  const [cartMutating, setCartMutating] = useState(false); const [pendingDish, setPendingDish] = useState<Dish | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null); const [approvalStage, setApprovalStage] = useState(0); const [order, setOrder] = useState<Order | null>(null);
  const [trackingStatus, setTrackingStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle'); const [trackingError, setTrackingError] = useState(''); const [trackingId, setTrackingId] = useState('');
  const [trackingPanelOpen, setTrackingPanelOpen] = useState(false); const [showAllOrders, setShowAllOrders] = useState(false); const [orders, setOrders] = useState<HistoryOrder[]>([]);
  const [ordersStatus, setOrdersStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle'); const [ordersError, setOrdersError] = useState('');
  const [address, setAddress] = useState(''); const [profileOpen, setProfileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false); const [accountEmail, setAccountEmail] = useState('');
  const [message, setMessage] = useState(''); const [chatLog, setChatLog] = useState<{ role: string; text: string }[]>([]); const [sending, setSending] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false); const [linkCopied, setLinkCopied] = useState(false); const [copyMessage, setCopyMessage] = useState('');
  const liveStatusRef = useRef({ id: '', status: '' });
  const trackingRequestRef = useRef(0); const restoredTrackingTokenRef = useRef(''); const trackingPanelRef = useRef<HTMLElement>(null); const ordersPanelRef = useRef<HTMLElement>(null);
  const groupLinkInputRef = useRef<HTMLInputElement>(null); const copyFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null); const profileButtonRef = useRef<HTMLButtonElement>(null); const profileFirstFieldRef = useRef<HTMLSelectElement>(null);
  const chatlogRef = useRef<HTMLDivElement>(null); const chatWasAtBottomRef = useRef(true); const [chatUnread, setChatUnread] = useState(false);
  useEffect(() => {
    const element = chatlogRef.current;
    if (!element) return;
    if (chatWasAtBottomRef.current) { element.scrollTop = element.scrollHeight; setChatUnread(false); }
    else setChatUnread(true);
  }, [chatLog]);
  const [groupToken, setGroupToken] = useState(''); const [group, setGroup] = useState<Group | null>(null); const [groupMenu, setGroupMenu] = useState<Dish[]>([]); const [groupLink, setGroupLink] = useState('');
  useEffect(() => () => { if (copyFeedbackTimerRef.current) clearTimeout(copyFeedbackTimerRef.current); }, []);
  useEffect(() => {
    setLinkCopied(false); setCopyMessage('');
    if (copyFeedbackTimerRef.current) clearTimeout(copyFeedbackTimerRef.current);
  }, [groupLink]);
  useEffect(() => {
    if (!token) {
      trackingRequestRef.current += 1; setOrder(null); setTrackingId(''); setTrackingPanelOpen(false); setTrackingStatus('idle'); setTrackingError(''); setCart(null); setCartStatus('idle'); setCartError(''); setCartActionError(''); setPendingDish(null); setOrders([]); setOrdersStatus('idle'); setOrdersError('');
      return;
    }
    restoredTrackingTokenRef.current = '';
    setError(''); setDiscoveryError(''); setDiscoveryStatus('idle');
    request('/api/profile').then((profile) => { setAccountEmail(profile.email || ''); setCity(profile.city); setDiet(profile.diet); setBudget(profile.budget); setAllergens(profile.allergens.join(', ')); setAddress(profile.address); }).catch((e: Error) => setError(e.message));
    void refreshCart();
    void loadOrders();
    void suggestNow();
  }, [token]);
  useEffect(() => {
    if (!profileMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !profileMenuRef.current?.contains(event.target)) {
        setProfileMenuOpen(false); setProfileOpen(false);
      }
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && !profileMenuRef.current?.contains(event.target)) {
        setProfileMenuOpen(false); setProfileOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault(); setProfileMenuOpen(false); setProfileOpen(false);
        window.requestAnimationFrame(() => profileButtonRef.current?.focus());
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleKeyDown);
    return () => { document.removeEventListener('pointerdown', handlePointerDown); document.removeEventListener('focusin', handleFocusIn); document.removeEventListener('keydown', handleKeyDown); };
  }, [profileMenuOpen]);
  useEffect(() => {
    if (!order || !token || ['DELIVERED', 'CANCELLED'].includes(order.status)) return;
    const orderId = order.id;
    let stopped = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let controller = new AbortController();
    async function connect() {
      let delay = 1000;
      while (!stopped) {
        controller = new AbortController();
        try {
          const response = await fetch(`${api}/api/orders/${orderId}/events`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
          if (!response.ok || !response.body) throw new Error('Live tracking unavailable');
          const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
          while (!stopped) {
            const { done, value } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true });
            let boundary = buffer.indexOf('\n\n');
            while (boundary >= 0) {
              const block = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
              if (block.startsWith('event: status')) {
                const raw = block.match(/^data: (.+)$/m)?.[1];
                if (raw) {
                  const next = JSON.parse(raw) as Order;
                  if (liveStatusRef.current.id !== next.id || liveStatusRef.current.status !== next.status) {
                    liveStatusRef.current = { id: next.id, status: next.status };
                    setChatLog((log) => [...log, { role: 'Genie', text: `Live order update: ${statusLabel(next.status)}` }]);
                  }
                  setOrder((current) => current?.id === next.id ? { ...current, ...next } : current);
                }
              }
              boundary = buffer.indexOf('\n\n');
            }
          }
        } catch (cause) {
          if (stopped || (cause instanceof Error && cause.name === 'AbortError')) break;
          setTrackingError(cause instanceof Error ? `${cause.message}; reconnecting to live tracking` : 'Live tracking interrupted; reconnecting');
        }
        if (!stopped) await new Promise<void>((resolve) => { retryTimer = setTimeout(resolve, delay); delay = Math.min(delay * 2, 10000); });
      }
    }
    void connect();
    return () => { stopped = true; controller.abort(); if (retryTimer) clearTimeout(retryTimer); };
  }, [order?.id, order?.status, token]);
  useEffect(() => {
    if (!token) return;
    const key = new URLSearchParams(window.location.search).get('group');
    if (!key) return;
    setGroupToken(key);
    setGroupLink(window.location.href);
    setGroupOpen(true);
    request(`/api/groups/${key}`).then(async (result) => { setGroup(result); const menuResult = await request(`/api/restaurants/${result.restaurant.id}/menu`); setGroupMenu(menuResult.dishes.filter((dish: Dish & { violation?: string }) => !dish.violation)); }).catch((e: Error) => setError(e.message));
  }, [token]);
  async function request(path: string, options: RequestInit = {}) {
    const response = await fetch(api + path, { ...options, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
    if (!response.ok) { const body = await response.json().catch(() => ({})); if (response.status === 401 && token) { localStorage.removeItem('twiggy_token'); setToken(''); } throw new Error(response.status === 401 ? 'Session expired. Sign in again.' : body.error || `Request failed (${response.status})`); }
    return response.status === 204 ? null : response.json();
  }
  async function refreshCart() {
    setCartStatus('loading'); setCartError(''); setCartActionError('');
    try { setCart(await request('/api/cart')); setCartStatus('ready'); return true; }
    catch (cause) { setCartError(cause instanceof Error ? cause.message : 'Could not load cart'); setCartStatus('error'); return false; }
  }
  async function loadOrders() {
    setOrdersStatus('loading'); setOrdersError('');
    try {
      const result = await request('/api/orders') as HistoryOrder[]; setOrders(result); setOrdersStatus('ready');
      if (restoredTrackingTokenRef.current !== token) {
        restoredTrackingTokenRef.current = token;
        const savedId = localStorage.getItem(`twiggy_tracking_${token}`);
        if (savedId && result.some((past) => past.id === savedId)) void selectOrder(savedId, false);
      }
      return true;
    }
    catch (cause) { setOrdersError(cause instanceof Error ? cause.message : 'Could not load order history'); setOrdersStatus('error'); return false; }
  }
  async function signIn(event: React.FormEvent) {
    event.preventDefault(); setError('');
    try { const result = await request(registering ? '/api/auth/register' : '/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password, city, diet, budget, allergens: allergens.split(',').map((s) => s.trim()).filter(Boolean) }) }); localStorage.setItem('twiggy_token', result.token); setToken(result.token); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to sign in'); }
  }
  async function find() {
    if (dishResultsRef.current) dishResultsRef.current.scrollTop = 0;
    setDiscoveryStatus('loading'); setDiscoveryError(''); setSuggestionPeriod('');
    try { setRestaurants(await request(`/api/restaurants?dish=${encodeURIComponent(query)}&limit=30`)); setVisibleRestaurants(8); setDiscoveryStatus('ready'); }
    catch (cause) { setDiscoveryError(cause instanceof Error ? cause.message : 'Search failed'); setDiscoveryStatus('error'); }
  }
  async function suggestNow() {
    if (dishResultsRef.current) dishResultsRef.current.scrollTop = 0;
    setDiscoveryStatus('loading'); setDiscoveryError('');
    try { const result = await request('/api/suggestions'); setSuggestionPeriod(result.period); setRestaurants(result.recommendations); setVisibleRestaurants(8); setDiscoveryStatus('ready'); }
    catch (cause) { setDiscoveryError(cause instanceof Error ? cause.message : 'Suggestions failed'); setDiscoveryStatus('error'); }
  }
  async function add(dish: Dish) {
    if (cartMutating) return;
    setCartActionError('');
    setCartMutating(true);
    try { const result = await request('/api/cart', { method: 'POST', body: JSON.stringify({ dish_id: dish.id, quantity: 1 }) }); setCart(result); setCartStatus('ready'); setCartError(''); setPreview(null); setApprovalStage(0); setPendingDish(null); }
    catch (cause) {
      const reason = cause instanceof Error ? cause.message : 'Could not add item';
      if (/another restaurant/i.test(reason) && cart?.items.length) { setPendingDish(dish); setCartActionError(`Your cart has items from ${cart.restaurant?.name ?? 'another restaurant'}. Replace it with ${dish.name}?`); }
      else if (/cart exceeds your budget/i.test(reason)) setCartActionError(cart ? `Adding ${dish.name} would bring the cart to ₹${cart.total + dish.price}, above your saved ₹${budget} budget. Your cart is unchanged.` : `Adding ${dish.name} exceeds your saved ₹${budget} budget. Your cart is unchanged.`);
      else setCartActionError(reason);
    } finally { setCartMutating(false); }
  }
  async function editItem(dishId: string, quantity: number) {
    if (cartMutating) return;
    setCartActionError('');
    setCartMutating(true);
    try { setCart(await request('/api/cart', { method: 'PATCH', body: JSON.stringify(quantity ? { operation: 'set', dish_id: dishId, quantity } : { operation: 'remove', dish_id: dishId }) })); setCartStatus('ready'); setCartError(''); setPreview(null); setApprovalStage(0); }
    catch (cause) { const reason = cause instanceof Error ? cause.message : 'Could not edit cart'; const item = cart?.items.find((current) => current.dish_id === dishId); const proposed = item ? cart!.total + (quantity - item.quantity) * item.price : cart?.total; setCartActionError(/cart exceeds your budget/i.test(reason) ? `This change would bring the cart to ₹${proposed}, above your saved ₹${budget} budget. Your cart is unchanged.` : reason); }
    finally { setCartMutating(false); }
  }
  async function confirmRestaurantReplacement() {
    if (!pendingDish || cartMutating) return;
    setCartMutating(true); setCartActionError('');
    try { setCart(await request('/api/cart/restaurant', { method: 'PUT', body: JSON.stringify({ dish_id: pendingDish.id }) })); setCartStatus('ready'); setCartError(''); setPreview(null); setApprovalStage(0); setPendingDish(null); }
    catch (cause) { setCartActionError(cause instanceof Error ? cause.message : 'Could not replace cart'); }
    finally { setCartMutating(false); }
  }
  async function selectOrder(orderId: string, scroll = true) {
    const requestId = ++trackingRequestRef.current;
    setTrackingId(orderId);
    if (order?.id !== orderId) setOrder(null);
    setTrackingPanelOpen(true);
    setTrackingStatus('loading'); setTrackingError('');
    localStorage.setItem(`twiggy_tracking_${token}`, orderId);
    if (scroll) window.setTimeout(() => trackingPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0);
    try {
      const result = await request(`/api/orders/${encodeURIComponent(orderId)}`) as Order;
      if (requestId !== trackingRequestRef.current) return;
      setOrder(result); liveStatusRef.current = { id: result.id, status: result.status }; setTrackingStatus('ready');
    } catch (cause) { if (requestId === trackingRequestRef.current) { setTrackingStatus('error'); setTrackingError(cause instanceof Error ? cause.message : 'Tracking failed'); } }
  }
  async function refreshOrder() { if (order) await selectOrder(order.id, false); }
  async function saveProfile(event: React.FormEvent) { event.preventDefault(); setProfileNotice(''); try { await request('/api/profile', { method: 'PUT', body: JSON.stringify({ city, diet, budget, address, allergens: allergens.split(',').map((s) => s.trim()).filter(Boolean) }) }); setProfileOpen(false); setProfileMenuOpen(false); setProfileNotice('Profile saved.'); window.setTimeout(() => setProfileNotice(''), 3500); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save profile'); } }
  async function signOut() { try { await request('/api/auth/logout', { method: 'POST' }); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Sign out failed'); } finally { localStorage.removeItem(`twiggy_tracking_${token}`); localStorage.removeItem('twiggy_token'); setToken(''); setProfileMenuOpen(false); setProfileOpen(false); } }
  async function previewCheckout() { if (checkoutBusy) return; setCheckoutBusy(true); setError(''); try { setPreview(await request('/api/orders/preview', { method: 'POST', body: '{}' })); setApprovalStage(0); } catch (e) { setError(e instanceof Error ? e.message : 'Could not review this order. Check your cart and try again.'); } finally { setCheckoutBusy(false); } }
  async function approveCheckout() { if (!preview || checkoutBusy) return; setCheckoutBusy(true); setError(''); try { const result = await request('/api/orders', { method: 'POST', body: JSON.stringify({ confirmation_id: preview.confirmation_id, second_approval: approvalStage === 1 }) }); if (result.requires_second_confirmation) { setApprovalStage(1); return; } setPreview(null); setApprovalStage(0); await refreshCart(); await loadOrders(); await selectOrder(result.id); } catch (e) { setError(e instanceof Error ? e.message : 'Could not confirm this order. Please review and retry.'); } finally { setCheckoutBusy(false); } }
  function speak(text: string) { if (!('speechSynthesis' in window)) { setError('Speech output is not supported by this browser.'); return; } window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(text)); }
  async function startGroup(restaurantId: string) { try { const created = await request('/api/groups', { method: 'POST', body: JSON.stringify({ restaurant_id: restaurantId }) }); setGroupToken(created.share_token); setGroupLink(created.share_url); setGroupOpen(true); const url = new URL(window.location.href); url.searchParams.set('group', created.share_token); window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`); setGroup(await request(`/api/groups/${created.share_token}`)); const menuResult = await request(`/api/restaurants/${restaurantId}/menu`); setGroupMenu(menuResult.dishes.filter((dish: Dish & { violation?: string }) => !dish.violation)); } catch (e) { setError(e instanceof Error ? e.message : 'Could not start group'); } }
  async function addGroupDish(dishId: string) { try { await request(`/api/groups/${groupToken}/items`, { method: 'POST', body: JSON.stringify({ dish_id: dishId, quantity: 1 }) }); setGroup(await request(`/api/groups/${groupToken}`)); } catch (e) { setError(e instanceof Error ? e.message : 'Could not add group item'); } }
  function updateGroupUrl(open: boolean) {
    const url = new URL(window.location.href);
    if (open && groupToken) url.searchParams.set('group', groupToken);
    else url.searchParams.delete('group');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }
  function closeGroupPanel() { setGroupOpen(false); updateGroupUrl(false); }
  function openGroupPanel() { setGroupOpen(true); updateGroupUrl(true); }
  async function copyGroupLink() {
    if (!groupLink) return;
    setLinkCopied(false); setCopyMessage('');
    if (copyFeedbackTimerRef.current) clearTimeout(copyFeedbackTimerRef.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
      await navigator.clipboard.writeText(groupLink);
      setLinkCopied(true); setCopyMessage('Copied!');
      copyFeedbackTimerRef.current = setTimeout(() => { setLinkCopied(false); setCopyMessage(''); }, 2000);
    } catch {
      setLinkCopied(false);
      setCopyMessage('Copy failed. The URL is selected; press Ctrl+C to copy it.');
      groupLinkInputRef.current?.focus();
      groupLinkInputRef.current?.select();
      copyFeedbackTimerRef.current = setTimeout(() => setCopyMessage(''), 5000);
    }
  }
  async function checkoutGroup() { try { await request(`/api/groups/${groupToken}/checkout`, { method: 'POST', body: '{}' }); setPreview(null); setApprovalStage(0); await refreshCart(); setGroup(await request(`/api/groups/${groupToken}`)); setProfileNotice('Group items added to your cart. Review the cart before checkout.'); } catch (e) { setError(e instanceof Error ? e.message : 'Group checkout failed'); } }
  async function sendMessage(event: React.FormEvent) {
    event.preventDefault(); const value = message.trim(); if (!value || sending) return;
    setMessage(''); setSending(true); setChatLog((log) => [...log, { role: 'You', text: value }, { role: 'Genie', text: '' }]);
    try {
      const response = await fetch(api + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ message: value }) });
      if (!response.ok || !response.body) { const body = await response.json(); throw new Error(body.error || 'Chat unavailable'); }
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
      while (true) {
        const { done, value: chunk } = await reader.read(); if (done) break; buffer += decoder.decode(chunk, { stream: true });
        let boundary = buffer.indexOf('\n\n');
        while (boundary >= 0) {
          const eventText = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
          const eventType = eventText.match(/^event: (.+)$/m)?.[1]; const raw = eventText.match(/^data: (.+)$/m)?.[1];
          if (raw) { const data = JSON.parse(raw); const addition = eventType === 'text' ? data : eventType === 'tool' ? `\n[Tool: ${data.name}]\n` : eventType === 'error' ? `\n${typeof data?.message === 'string' && data.message.trim() ? data.message : 'Genie could not complete this request. Please try again.'}` : ''; if (addition) setChatLog((log) => log.map((item, index) => index === log.length - 1 ? { ...item, text: item.text + addition } : item)); }
          boundary = buffer.indexOf('\n\n');
        }
      }
      setPreview(null); setApprovalStage(0); await refreshCart();
    } catch (e) { setChatLog((log) => log.map((item, index) => index === log.length - 1 ? { ...item, text: e instanceof Error ? e.message : 'Chat failed' } : item)); }
    finally { setSending(false); }
  }
  if (!token) return <main className="login"><h1>Twiggy Genie</h1><p>Find food that fits your preferences.</p><form onSubmit={signIn}><label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label><label>Password<input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></label>{registering && <><label>City<select value={city} onChange={(e) => setCity(e.target.value)}>{['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune'].map((c) => <option key={c}>{c}</option>)}</select></label><label>Diet<select value={diet} onChange={(e) => setDiet(e.target.value)}>{['veg','jain','eggetarian','nonveg'].map((d) => <option key={d}>{d}</option>)}</select></label><label>Budget (₹)<input type="number" min="1" value={budget} onChange={(e) => setBudget(Number(e.target.value))} /></label><label>Allergens (comma-separated)<input value={allergens} onChange={(e) => setAllergens(e.target.value)} /></label></>}<button>{registering ? 'Create account' : 'Sign in'}</button></form><button className="secondary" onClick={() => setRegistering(!registering)}>{registering ? 'Already have an account?' : 'Create an account'}</button>{error && <p role="alert">{error}</p>}</main>;
  return <main className="app-shell">
    <header className="app-header">
      <div className="brand-lockup"><div className="brand-mark" aria-hidden="true">T</div><div><h1>Twiggy Genie</h1><p>Discover food for your preferences</p></div></div>
      <div className="header-actions"><span className="city-chip"><span aria-hidden="true">⌖</span> Delivering in {city}</span><button className="secondary header-orders" onClick={() => { setShowAllOrders(false); ordersPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Orders</button><div className="profile-menu-anchor" ref={profileMenuRef}><button ref={profileButtonRef} type="button" className="profile-avatar-button" aria-label={`Open profile menu${accountEmail ? ` for ${accountEmail}` : ''}`} aria-haspopup="dialog" aria-expanded={profileMenuOpen} onClick={() => { setProfileMenuOpen((open) => !open); setProfileOpen(false); window.requestAnimationFrame(() => { if (!profileMenuOpen) profileMenuRef.current?.querySelector<HTMLButtonElement>('.profile-dropdown button')?.focus(); }); }}>{accountEmail ? accountEmail.split('@')[0].split(/[._\-\s]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || accountEmail.slice(0, 1).toUpperCase() : <UserRound size={20} aria-hidden="true" />}</button>{profileMenuOpen && <section className="profile-dropdown" role="dialog" aria-label="Profile menu"><div className="profile-account"><strong>{accountEmail || 'Your account'}</strong>{accountEmail && <span>Signed in</span>}</div><div className="profile-preferences"><p><span>Delivery area</span><strong>{city}</strong></p><p><span>Diet</span><strong>{dietLabel(diet)}</strong></p><p><span>Budget</span><strong>₹{budget}</strong></p><p><span>Allergens</span><strong>{allergens.trim() || 'None saved'}</strong></p></div>{profileOpen && <form className="profile-edit-form" onSubmit={saveProfile}>
            <label>City<select ref={profileFirstFieldRef} value={city} onChange={(e) => setCity(e.target.value)}>{['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune'].map((c) => <option key={c}>{c}</option>)}</select></label>
            <label>Diet<select value={diet} onChange={(e) => setDiet(e.target.value)}>{['veg','jain','eggetarian','nonveg'].map((d) => <option key={d}>{d}</option>)}</select></label>
            <label>Budget (₹)<input type="number" min="1" value={budget} onChange={(e) => setBudget(Number(e.target.value))} /></label>
            <label>Allergens<input value={allergens} onChange={(e) => setAllergens(e.target.value)} /></label>
            <label>Address<input value={address} onChange={(e) => setAddress(e.target.value)} /></label>
            <button type="submit">Save profile</button>
          </form>}<div className="profile-menu-actions">{!profileOpen && <button type="button" className="secondary" onClick={() => { setProfileOpen(true); window.requestAnimationFrame(() => profileFirstFieldRef.current?.focus()); }}>Edit profile</button>}<button type="button" className="profile-menu-signout" onClick={() => void signOut()}>Sign out</button></div></section>}</div></div>
    </header>
    {error && <p className="page-error" role="alert">{error}</p>}
    {profileNotice && <p className="page-success" role="status">{profileNotice}</p>}
    <div className="layout">
      <div className="main-column">
        <article className="chat-panel">
          <div className="panel-heading"><h2>Chat with Genie</h2><span className={`online-indicator${sending ? ' is-responding' : ''}`} role="status"><i />{sending ? 'Responding' : 'Ready'}</span></div>
          <div className="chatlog" ref={chatlogRef} aria-live="polite" onScroll={(event) => { const element = event.currentTarget; chatWasAtBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 36; if (chatWasAtBottomRef.current) setChatUnread(false); }}>
            {chatLog.length === 0 && <div className="chat-empty"><p className="chat-welcome">What are you craving?</p><p className="chat-hint">Tell Genie your taste, budget and dietary preferences.</p><div className="chat-suggestions" role="group" aria-label="Suggested requests">{['Find a spicy vegetarian meal under ₹300', 'Suggest a quick lunch under ₹250', 'Show Jain-friendly options'].map((suggestion) => <button type="button" className="chat-suggestion" key={suggestion} onClick={() => setMessage(suggestion)}>{suggestion}</button>)}</div></div>}
            {chatLog.map((item, index) => <div className={`chatmessage ${item.role === 'You' ? 'from-user' : 'from-genie'}`} key={index}>
              <strong>{item.role === 'You' ? 'You' : 'Genie'}</strong><div className="chat-copy">{item.text.split(/(\[Tool: [^\]]+\])/g).map((part, partIndex) => { const name = toolName(part); return name ? <details className="tool-activity" key={`${index}-${partIndex}`}><summary><span className="activity-dot" />{toolLabel(name)}</summary><code>{name}</code></details> : part ? <MarkdownText key={`${index}-${partIndex}`} source={part} /> : null; })}</div>
              {item.role === 'Genie' && item.text && <button className="speak" onClick={() => speak(item.text)}>Speak</button>}
            </div>)}
          </div>
          {chatUnread && <button className="new-message-button" onClick={() => { const element = chatlogRef.current; if (element) element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' }); chatWasAtBottomRef.current = true; setChatUnread(false); }}>New messages ↓</button>}
          <VoiceComposer message={message} setMessage={setMessage} disabled={sending} token={token} api={api} onSend={sendMessage} />
        </article>
        <section className="discovery-panel">
          <div className="section-heading"><div><span className="eyebrow">DISCOVER</span><h2>Find a dish</h2><p>Explore dishes that fit your saved preferences.</p></div><button className="secondary suggestion-button" onClick={suggestNow} disabled={discoveryStatus === 'loading'}>Suggestions for now</button></div>
          {suggestionPeriod && discoveryStatus === 'ready' && <p className="status-note">Showing {suggestionPeriod} picks</p>}
          <form className="search" onSubmit={(event) => { event.preventDefault(); void find(); }}>
            <input aria-label="Search dishes" placeholder="Search dishes" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button disabled={discoveryStatus === 'loading'}>{discoveryStatus === 'loading' ? 'Searching...' : 'Search'}</button>
          </form>
          <div className="dish-results-scroll" ref={dishResultsRef} role="region" aria-label="Restaurant and dish results" tabIndex={0}>
          {discoveryStatus === 'loading' && <p className="resource-state" role="status">Loading dishes...</p>}
          {discoveryStatus === 'error' && <div className="resource-error" role="alert"><span>Search failed: {discoveryError}</span><button className="secondary" onClick={() => void (suggestionPeriod ? suggestNow() : find())}>Retry</button></div>}
          {discoveryStatus === 'ready' && restaurants.length === 0 && <p className="resource-state empty-discovery">No matching dishes. Try another dish or adjust your search.</p>}
          {discoveryStatus === 'ready' && restaurants.slice(0, visibleRestaurants).map((restaurant) => <article className="restaurant-card" key={restaurant.id}>
            <div className="restaurant-heading"><div><h3>{restaurant.name}</h3><p>{restaurant.cuisine} <span>·</span> {restaurant.rating.toFixed(1)} ★</p></div><button className="secondary group-start" onClick={() => startGroup(restaurant.id)}>Start group order</button></div>
            {restaurant.dishes.map((dish) => {
              const inCart = cart?.items.find((item) => item.dish_id === dish.id);
              return <div className="dish dish-result" key={dish.id}><div className="dish-copy"><strong>{dish.name}</strong><span className="dish-price">₹{dish.price}</span><div className="dish-facts"><span>Estimated {dish.etaMinutes} min</span><span>Spice {dish.spiceLevel}/5</span>{dish.rating !== undefined && <span>Dish rating {dish.rating.toFixed(1)} ★</span>}</div><div className="dish-tags"><span>Within ₹{budget}</span>{dish.vegType && <span>{dietLabel(dish.vegType)}</span>}{dish.jainFriendly && <span>Jain-friendly</span>}{dish.allergens?.length ? <span>Declared allergens: {dish.allergens.join(', ')}</span> : <span>No declared allergens</span>}</div></div>{inCart ? <div className="result-quantity-controls" aria-label={`${dish.name} in cart`}><button aria-label={`Decrease ${dish.name}`} disabled={cartMutating} onClick={() => void editItem(dish.id, inCart.quantity - 1)}>−</button><span>{inCart.quantity}</span><button aria-label={`Increase ${dish.name}`} disabled={cartMutating} onClick={() => void editItem(dish.id, inCart.quantity + 1)}>+</button></div> : <button className="add-button" disabled={cartMutating} onClick={() => void add(dish)}>{cartMutating ? 'Updating...' : 'Add'}</button>}</div>;
            })}
          </article>)}
          {discoveryStatus === 'ready' && visibleRestaurants < restaurants.length && <button className="show-more" onClick={() => setVisibleRestaurants((count) => count + 8)}>Show more restaurants <span>({restaurants.length - visibleRestaurants} remaining)</span></button>}
          </div>
        </section>
      </div>
      <aside className="sidebar">
        {group && groupOpen && <section className="group-panel">
          <div className="group-panel-heading"><h2>Group order · {group.restaurant.name}</h2><button type="button" className="group-close" aria-label="Close group order" title="Close group order" onClick={closeGroupPanel}><X size={20} strokeWidth={2.1} aria-hidden="true" /></button></div><p>Shared total: ₹{group.total}</p>
          <div className="group-item-list" aria-label="Group order items">{group.items.map((item, index) => <p key={index}><span>{item.member}</span><span>{item.quantity} × {item.name}</span></p>)}</div>
          {groupLink && <div className="share-link-field"><label htmlFor="group-invitation-link">Share link</label><div className="share-link-control"><input id="group-invitation-link" ref={groupLinkInputRef} readOnly value={groupLink} onFocus={(event) => event.currentTarget.select()} aria-describedby="group-copy-feedback" /><button type="button" className="copy-link-button" aria-label="Copy group invitation link" title="Copy group invitation link" onClick={() => void copyGroupLink()}>{linkCopied ? <Check size={19} strokeWidth={2.4} aria-hidden="true" /> : <Copy size={18} strokeWidth={2} aria-hidden="true" />}</button></div><span id="group-copy-feedback" className={`share-link-feedback${copyMessage && !linkCopied ? ' is-error' : ''}`} role="status" aria-live="polite">{copyMessage}</span></div>}
          {group.can_checkout && <button onClick={checkoutGroup}>Move group items to checkout</button>}
          {groupMenu.slice(0, 12).map((dish) => <button className="group-dish" key={dish.id} onClick={() => addGroupDish(dish.id)}>Add {dish.name} - ₹{dish.price}</button>)}
        </section>}
        {group && !groupOpen && <section className="group-reopen"><div><span className="eyebrow">GROUP ORDER</span><strong>{group.restaurant.name}</strong><p>{group.items.length} {group.items.length === 1 ? 'item' : 'items'} · ₹{group.total}</p></div><button type="button" onClick={openGroupPanel}>Open group order</button></section>}
        <section className="cart-panel">
          <div className="section-heading"><h2>Your cart</h2><button className="secondary" onClick={() => void refreshCart()} disabled={cartStatus === 'loading'}>Refresh</button></div>
          {cartStatus === 'loading' && <p className="resource-state" role="status">Loading cart...</p>}
          {cartStatus === 'error' && <div className="resource-error" role="alert"><span>Could not load cart: {cartError}</span><button className="secondary" onClick={() => void refreshCart()}>Retry</button></div>}
          {cartStatus === 'ready' && cartError && <p className="resource-error" role="alert">{cartError}</p>}
          {cartActionError && <p className="resource-error" role="alert">{cartActionError}</p>}
          {cartStatus === 'ready' && cart && cart.items.length === 0 && <div className="empty-cart"><ShoppingBasket size={28} strokeWidth={1.7} aria-hidden="true" /><strong>Your cart is empty</strong><p>Add a dish or ask Genie for a recommendation.</p></div>}
          {cartStatus === 'ready' && cart && cart.items.length > 0 && <>
            <p className="cart-restaurant">From {cart.restaurant?.name}</p>
            {cart.items.map((item) => <div className="dish cart-item" key={item.dish_id}><div className="cart-item-copy"><strong>{item.name}</strong><span>₹{item.price} each · Line total ₹{item.price * item.quantity}</span></div><div className="quantity-controls"><button aria-label={`Decrease ${item.name}`} disabled={cartMutating} onClick={() => void editItem(item.dish_id, item.quantity - 1)}>−</button><span aria-live="polite">{item.quantity}</span><button aria-label={`Increase ${item.name}`} disabled={cartMutating} onClick={() => void editItem(item.dish_id, item.quantity + 1)}>+</button><button className="remove-button" disabled={cartMutating} onClick={() => void editItem(item.dish_id, 0)}>Remove</button></div></div>)}
            <div className="cart-summary"><span>Total</span><strong>₹{cart.total}</strong></div><button className="checkout" disabled={checkoutBusy || cartMutating} onClick={previewCheckout}>{checkoutBusy ? 'Loading review...' : 'Review order'}</button>
          </>}
          {pendingDish && <div className="replace-cart-confirm" role="group" aria-label="Confirm restaurant change"><p>Replace the current cart with <strong>{pendingDish.name}</strong> from another restaurant?</p><button disabled={cartMutating} onClick={() => void confirmRestaurantReplacement()}>Replace cart</button><button className="secondary" onClick={() => { setPendingDish(null); setCartActionError(''); }}>Keep current cart</button></div>}
          {preview && <div className="preview"><h3>Review your order</h3>{preview.items.map((item, index) => <p className="preview-line" key={index}><span>{item.quantity} × {item.name}</span><strong>₹{item.unit_price * item.quantity}</strong></p>)}<p className="preview-total"><span>Total</span><strong>₹{preview.total}</strong></p><p>Estimated delivery: {preview.eta_minutes} min</p><p className="supporting">Confirmation expires at {new Date(preview.expires_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.</p>{preview.requires_second_confirmation && <p className="approval-note">Orders above ₹2,000 require a second confirmation.</p>}<button disabled={checkoutBusy} onClick={approveCheckout}>{checkoutBusy ? 'Confirming...' : approvalStage ? 'Confirm order again' : 'Confirm order'}</button><button className="secondary" disabled={checkoutBusy} onClick={() => { setPreview(null); setApprovalStage(0); }}>Cancel review</button></div>}
        </section>
        {trackingPanelOpen && <section className="order-tracking-panel" ref={trackingPanelRef} aria-live="polite">
          <div className="section-heading"><div><span className="eyebrow">DELIVERY UPDATES</span><h2>Order tracking</h2></div><button type="button" className="secondary close-order-details" aria-label="Close order details" onClick={() => setTrackingPanelOpen(false)}>Close</button></div>
          {trackingStatus === 'loading' && <p className="resource-state" role="status">Loading selected order status...</p>}
          {trackingStatus === 'error' && <div className="resource-error" role="alert"><span>Could not load this order: {trackingError}</span><button className="secondary" onClick={() => trackingId && void selectOrder(trackingId, false)}>Retry</button></div>}
          {trackingError && trackingStatus === 'ready' && <p className="resource-error" role="status">Live updates reconnecting: {trackingError}</p>}
          {order && trackingStatus === 'ready' && <>
            <p className="active-order-restaurant"><strong>{order.restaurant?.name ?? orders.find((past) => past.id === order.id)?.restaurant.name ?? 'Restaurant order'}</strong><span className={`history-status status-${order.status.toLowerCase()}`}>{statusLabel(order.status)}</span></p>
            <div className="order-reference"><span>Order reference: <strong>{order.id.slice(0, 8)}</strong></span><details><summary>Full order ID</summary><code>{order.id}</code></details></div>
            {order.createdAt && <p>Placed {formatDate(order.createdAt)}</p>}
            {order.items?.map((item, index) => <p className="tracking-item" key={`${item.dishId ?? item.name}-${index}`}>{item.quantity} × {item.name}</p>)}
            <p className="tracking-total">Total <strong>₹{order.total}</strong></p>
            {order.status === 'CANCELLED' ? <p className="status-note">This order was cancelled.</p> : order.status === 'DELIVERED' ? <p className="status-note">This order has been delivered.</p> : <><p className="order-status">Current status <strong>{statusLabel(order.status)}</strong></p><div className="tracking-progress" aria-label={`Delivery progress: ${statusLabel(order.status)}`}>{orderStages.map((stage) => <span className={orderStages.indexOf(stage) <= orderStages.indexOf(order.status) ? 'complete' : ''} key={stage}><i />{statusLabel(stage)}</span>)}</div></>}
            {!['DELIVERED', 'CANCELLED'].includes(order.status) && <button className="secondary" onClick={() => void refreshOrder()}>Refresh status</button>}
            {['PLACED','ACCEPTED'].includes(order.status) && <button className="secondary" onClick={async () => { try { const cancelled = await request('/api/orders/' + order.id + '/cancel', { method: 'POST' }); setOrder({ ...order, ...cancelled }); setTrackingStatus('ready'); setTrackingError(''); liveStatusRef.current = { id: cancelled.id, status: cancelled.status }; setChatLog((log) => [...log, { role: 'Genie', text: `Live order update: ${statusLabel(cancelled.status)}` }]); await loadOrders(); } catch (cause) { setTrackingError(cause instanceof Error ? cause.message : 'Cancellation failed'); } }}>Cancel order</button>}
          </>}
        </section>}
        <section className="order-history-panel" ref={ordersPanelRef}>
          <div className="section-heading"><div><span className="eyebrow">PAST ORDERS</span><h2>Order history</h2></div><button className="secondary" onClick={() => void loadOrders()} disabled={ordersStatus === 'loading'}>Refresh</button></div>
          {ordersStatus === 'loading' && <p className="resource-state" role="status">Loading order history...</p>}
          {ordersStatus === 'error' && <div className="resource-error" role="alert"><span>Could not load order history: {ordersError}</span><button className="secondary" onClick={() => void loadOrders()}>Retry</button></div>}
          {ordersStatus === 'ready' && orders.length === 0 && <p className="resource-state">No orders yet.</p>}
          {ordersStatus === 'ready' && orders.slice(0, showAllOrders ? orders.length : 3).map((past) => <article className="historyOrder" key={past.id}><div><strong>{past.restaurant.name}</strong><span className={`history-status status-${past.status.toLowerCase()}`}>{statusLabel(past.status)}</span></div><p>{formatDate(past.createdAt)} · ₹{past.total}</p><button aria-label={`View details for order from ${past.restaurant.name}`} onClick={() => void selectOrder(past.id)}>View details</button></article>)}
          {ordersStatus === 'ready' && orders.length > 3 && <button className="history-toggle" onClick={() => setShowAllOrders((value) => !value)}>{showAllOrders ? 'Show recent orders' : `View all ${orders.length} orders`}</button>}
        </section>
      </aside>
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);

