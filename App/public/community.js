'use strict';

const bullionCommunity = {
  view: 'discover', author: null, page: 0, request: 0, loading: false,
  profile: null, moderator: false, account: null, discoverMetal: '', discoverType: '', myPostType: 'all', profilePostType: 'all'
};
const communityPageSize = 12;
const communityMetals = ['Gold','Silver','Platinum','Palladium','Copper'];
const communityAvatarMetals = ['gold','silver','platinum','palladium','copper'];
const communityPhotoTypes = ['Coin','Round','Bar','Display'];
const communityItemTypeLabel = type => type === 'Display' ? 'Collection display' : type;
const communityNode = id => document.getElementById(id);
const communityPhotoPath = post => post.status === 'approved' ? post.public_photo_path : post.photo_path;

function communityElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function communityButton(label, action, className = 'communitySecondary') {
  const button = communityElement('button', className, label);
  button.type = 'button';
  button.onclick = action;
  return button;
}

function communityOptions(label, className = 'communityPostOptions') {
  const options = communityElement('details', className);
  const toggle = communityElement('summary', '', '•••');
  toggle.setAttribute('aria-label', label);
  options.append(toggle);
  return options;
}

function communityReactionButton(path, count, action) {
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const button = communityButton('', action, 'communityReaction');
  const icon = document.createElementNS(svgNamespace, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  const outline = document.createElementNS(svgNamespace, 'path');
  outline.setAttribute('d', path);
  icon.append(outline);
  button.append(icon, communityElement('span', '', String(count)));
  return button;
}

function openBullionNewsSection(section) {
  const community = section === 'community' || section === 'review';
  const groups = section === 'groups';
  if (groups || community) recordBenzaActivity(groups ? 'groups' : 'community');
  communityNode('groupsPanel').hidden = !groups;
  communityNode('groupsTab').setAttribute('aria-pressed', groups);
  communityNode('communityPanel').hidden = !community;
  communityNode('communityMarketNews').hidden = community || groups;
  communityNode('newsRefreshButton').hidden = community || groups;
  communityNode('communityNewsTab').setAttribute('aria-pressed', !community && !groups);
  communityNode('communityGalleryTab').setAttribute('aria-pressed', community);
  if (community) void showBullionGallery(section === 'review' ? 'review' : 'discover');
  else {
    bullionCommunity.request++;
    bullionCommunity.loading = false;
    communityNode('communityFeed').replaceChildren();
    if (groups) void showCollectorGroups();
    else if (communityNode('newsScreen').classList.contains('show')) void loadMarketNews(false);
  }
}

function openCommunityProfileSettings(userId) {
  if (currentUser?.id !== userId) return;
  const dialog = communityElement('dialog', 'communityListDialog communitySettingsDialog');
  dialog.setAttribute('aria-label', 'Community settings');
  const head = communityElement('header', 'communityProfileHead');
  const close = communityButton('×', () => dialog.close(), 'communityListClose');
  close.setAttribute('aria-label', 'Close Community settings');
  head.append(communityElement('h3', '', 'Community settings'), close);
  const scroll = communityElement('div', 'communityListScroll');
  const preferences = communityElement('section', 'communityAlertSettings');
  const notifications = communityElement('section', 'communityNotificationSection');
  const heading = communityElement('h4', '', 'Notifications');
  heading.id = 'communityNotificationHeading';
  notifications.setAttribute('aria-labelledby', heading.id);
  notifications.append(heading, preferences);
  scroll.append(notifications);
  dialog.append(head, scroll);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  void showCommunityAlertSettings(preferences, userId);
}

async function showCommunityAlertSettings(panel, userId) {
  const message = communityElement('p', 'communityStatus');
  message.setAttribute('role','status');
  panel.replaceChildren(message);
  try {
    const [prefs, membership] = await Promise.all([
      communityData(supabaseClient.from('community_alert_preferences').select('reply,mention,comment,likes,follows,group_invites').eq('user_id',userId).maybeSingle()),
      communityData(supabaseClient.from('community_moderators').select('review_alerts_since').eq('user_id',userId).maybeSingle())
    ]);
    if (currentUser?.id !== userId || !panel.isConnected) return;
    const choices = [['reply','Replies to me'],['mention','@mentions'],['comment','Comments on my posts'],['likes','Likes on my posts'],['follows','New followers'],['group_invites','Group invitations']];
    if (membership.data) choices.push(['moderator','Moderator review and report alerts']);
    const switches = new Map();
    const selected = key => key === 'moderator' ? membership.data?.review_alerts_since : prefs.data?.[key];
    for (const [key,label] of [['all','Community notifications'], ...choices]) {
      const input = communityElement('input');
      input.type = 'checkbox';
      input.setAttribute('role','switch');
      switches.set(key,input);
      input.checked = key === 'all' ? choices.some(([kind]) => selected(kind)) : !!selected(key);
      const row = communityElement('label','communityAlertChoice');
      row.append(label,input);
      panel.insertBefore(row,message);
      input.onchange = async () => {
        for (const control of switches.values()) control.disabled = true;
        const enabled = input.checked;
        try {
          if (enabled && isBenzaNativeRuntime()) {
            const result = await nativeBenzaNotifications().enable();
            if (result.permission !== 'granted' || !result.token) throw new Error('Enable notifications in iPhone Settings first.');
            if (currentUser?.id !== userId) return;
            await saveNativeBenzaSubscription(result.token);
          } else if (enabled) {
            if (!('Notification' in window) || !navigator.serviceWorker) throw new Error('Push unavailable');
            const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
            if (permission !== 'granted') throw new Error('Push permission required');
            const publicKey = await getBenzaVapidPublicKey(true);
            const reg = await navigator.serviceWorker.ready;
            const sub = await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(publicKey)});
            if (currentUser?.id !== userId) return;
            await saveBenzaPushSubscription(sub);
          }
          if (currentUser?.id !== userId) return;
          const since = enabled ? new Date().toISOString() : null;
          const changed = key === 'all' ? choices.filter(([kind]) => switches.get(kind).checked !== enabled) : [[key]];
          const fields = Object.fromEntries(changed.filter(([kind]) => kind !== 'moderator').map(([kind]) => [kind,since]));
          if (Object.keys(fields).length) {
            await communityData(supabaseClient.from('community_alert_preferences').upsert({user_id:userId,...fields},{defaultToNull:false}));
            for (const kind of Object.keys(fields)) switches.get(kind).checked = enabled;
          }
          if (changed.some(([kind]) => kind === 'moderator') && currentUser?.id === userId) {
            await communityData(supabaseClient.from('community_moderators').update({review_alerts_since:since}).eq('user_id',userId).select('user_id').single());
            switches.get('moderator').checked = enabled;
          }
          message.textContent = 'Preference saved.';
        } catch (error) {
          if (key !== 'all') input.checked = !enabled;
          message.textContent = error.message?.includes('iPhone Settings') ? error.message : 'Couldn’t save every change. Please try again.';
        } finally {
          switches.get('all').checked = choices.some(([kind]) => switches.get(kind).checked);
          for (const control of switches.values()) control.disabled = false;
        }
      };
    }
  } catch { message.textContent = 'Couldn’t load notification preferences. Reopen settings to retry.'; }
}

async function openCommunityConversation(postId, commentId) {
  if (!currentUser) return;
  if (['group','invites'].includes(postId) && /^[a-f0-9-]{36}$/i.test(commentId)) {
    openNews('groups');
    if (postId === 'invites') { await showCollectorGroups('Invitations'); return; }
    const viewer = currentUser.id;
    const panel = communityNode('groupsBody');
    const initialView = panel.firstElementChild;
    const {data,error} = await supabaseClient.from('collector_group_members')
      .select('collector_groups(id,name,bio,topic,is_private,finish,initials,creator_id)')
      .eq('profile_id',viewer).eq('group_id',commentId).maybeSingle();
    if (currentUser?.id !== viewer || communityNode('groupsPanel').hidden ||
        !communityNode('newsScreen').classList.contains('show') || panel.firstElementChild !== initialView) return;
    if (!error && data?.collector_groups) await showCollectorChat(data.collector_groups);
    else panel.prepend(communityElement('p','communityStatus','This group is unavailable.'));
    return;
  }
  if (postId === 'profile' && /^[a-f0-9-]{36}$/i.test(commentId)) {
    openNews();
    await showBullionGallery('profile',commentId);
    return;
  }
  if (!/^[a-f0-9-]{36}$/i.test(postId)) return;
  openNews();
  bullionCommunity.alertPost = postId;
  bullionCommunity.alertComment = commentId;
  await showBullionGallery('conversation');
}

async function openCommunityReviewFromAlert() {
  const userId = currentUser?.id;
  if (!userId) return;
  try {
    const {data} = await communityData(supabaseClient.from('community_moderators')
      .select('user_id').eq('user_id', userId).maybeSingle());
    if (data && currentUser?.id === userId) openNews('review');
  } catch (error) {
    console.warn('Could not open the Community review queue:', error);
  }
}

let communityNotificationListener;
async function connectCommunityNotificationRoute() {
  const plugin = nativeBenzaNotifications();
  if (!plugin?.consumeCommunityReviewTap) return;
  try {
    communityNotificationListener ??= plugin.addListener('communityReviewTap', () => void consumeTap());
    await communityNotificationListener;
    await consumeTap();
  } catch (error) {
    communityNotificationListener = null;
    console.warn('Could not connect Community notification routing:', error);
  }
  async function consumeTap() {
    if (!currentUser) return;
    try {
      const {pending, route} = await plugin.consumeCommunityReviewTap();
      if (route?.startsWith("community-thread/")) {
        const [,post,comment] = route.split("/");
        await openCommunityConversation(post,comment);
        return;
      }
      if (pending) await openCommunityReviewFromAlert();
    } catch (error) {
      console.warn('Could not read Community notification route:', error);
    }
  }
}

function communityStatus(message) {
  communityNode('communityStatus').textContent = message;
}

async function communityData(query) {
  const {data, error, count} = await query;
  if (error) throw error;
  return {data, count};
}

function communitySignIn(reason) {
  return !!currentUser || requestAccountAccess(reason, 'community');
}

function communityCurrent(request, userId) {
  return bullionCommunity.request === request && (currentUser?.id || null) === userId;
}

async function showBullionGallery(view, author = null) {
  if ((view === 'mine' || view === 'following' || view === 'blocked') && !communitySignIn('use Bullion Community')) return;
  if (view === 'profile' && (bullionCommunity.view !== view || bullionCommunity.author !== author)) {
    bullionCommunity.profilePostType = 'all';
  }
  bullionCommunity.view = view;
  bullionCommunity.author = author;
  bullionCommunity.page = 0;
  for (const button of document.querySelectorAll('[data-community-view]')) {
    button.setAttribute('aria-pressed', button.dataset.communityView === view);
  }
  await loadBullionGallery();
}

function updateCommunityDiscoverFilters() {
  const {view, discoverMetal, discoverType} = bullionCommunity;
  const selection = [discoverMetal, communityItemTypeLabel(discoverType)].filter(Boolean).join(' · ');
  communityNode('communityDiscoverFilters').hidden = view !== 'discover';
  communityNode('communityDiscoverSelection').textContent = selection;
  communityNode('communityClearFilters').hidden = !selection;
}

function openCommunityDiscoverFilters() {
  const metal = communitySelect(['All metals', ...communityMetals]);
  metal.options[0].value = '';
  metal.value = bullionCommunity.discoverMetal;
  const type = communitySelect(['All types', ...communityPhotoTypes, 'Discussion'], communityItemTypeLabel);
  type.options[0].value = '';
  type.value = bullionCommunity.discoverType;
  function syncMetalFilter() {
    metal.disabled = type.value === 'Discussion';
  }
  type.addEventListener('change', syncMetalFilter);
  syncMetalFilter();
  openCommunityDialog('Filter Discover', [communityFormField('Metal', metal), communityFormField('Item type', type)], 'Apply filters', () => {
    bullionCommunity.discoverMetal = metal.disabled ? '' : metal.value;
    bullionCommunity.discoverType = type.value;
  });
}

function clearCommunityDiscoverFilters() {
  bullionCommunity.discoverMetal = '';
  bullionCommunity.discoverType = '';
  void loadBullionGallery();
}

function filterCommunityBlockedCollectors(query, column, blockedIds) {
  return blockedIds.length ? query.not(column, 'in', '(' + blockedIds.join(',') + ')') : query;
}

function renderCommunitySearch(userId, blockedIds) {
  const panel = communityElement('section', 'communityPeopleSearch');
  const form = communityElement('form', 'communityPeopleForm');
  form.setAttribute('role', 'search');
  form.setAttribute('aria-label', 'Find collectors');
  const field = communityElement('input');
  field.type = 'search';
  field.placeholder = 'Search by display name';
  field.setAttribute('aria-label', 'Search by display name');
  field.maxLength = 32;
  field.required = true;
  const submit = communityElement('button', 'communityPrimary', 'Search');
  submit.type = 'submit';
  const status = communityElement('p', 'communitySearchStatus');
  status.setAttribute('role', 'status');
  const results = communityElement('ul', 'communityPeopleResults');
  form.append(field, submit);
  panel.append(communityElement('h3', '', 'Find collectors'), form, status, results);
  form.onsubmit = async event => {
    event.preventDefault();
    const term = field.value.trim();
    if (submit.disabled) return;
    results.replaceChildren();
    if (term.length < 2) {
      status.textContent = 'Enter at least two characters.';
      return;
    }
    submit.disabled = true;
    status.textContent = 'Searching…';
    try {
      const literal = term.replace(/[\\%_]/g, character => '\\' + character);
      const query = supabaseClient.from('community_profiles')
        .select('id,display_name,avatar_style,avatar_initials').ilike('display_name', '%' + literal + '%');
      const {data} = await communityData(filterCommunityBlockedCollectors(query, 'id', blockedIds)
        .order('display_name').order('id').limit(21));
      if (!panel.isConnected || (currentUser?.id || null) !== userId) return;
      for (const profile of data.slice(0, 20)) {
        const row = communityElement('li');
        const action = communityButton('', () => showBullionGallery('profile', profile.id), 'communityPersonResult');
        const avatar = communityAvatar(profile);
        action.append(avatar, communityElement('strong', '', profile.display_name));
        row.append(action);
        results.append(row);
      }
      status.textContent = data.length > 20 ? 'Showing 20 matches. Enter more of the name to narrow your search.'
        : data.length ? '' : 'No collectors found.';
    } catch {
      if (panel.isConnected && (currentUser?.id || null) === userId) status.textContent = 'Couldn’t search for collectors. Try again.';
    } finally {
      submit.disabled = false;
    }
  };
  return panel;
}

async function loadMoreBullionPosts() {
  if (!bullionCommunity.loading) await loadBullionGallery(true);
}

async function loadBullionGallery(append = false, filterOnly = false) {
  const request = ++bullionCommunity.request;
  const userId = currentUser?.id || null;
  const {view, author, page, discoverMetal, discoverType} = bullionCommunity;
  const postType = view === 'mine' ? bullionCommunity.myPostType : bullionCommunity.profilePostType;
  updateCommunityDiscoverFilters();
  communityNode('communityBlockedTab').hidden = !userId;
  const feed = communityNode('communityFeed');
  const more = communityNode('communityMore');
  bullionCommunity.loading = true;
  if (!append && !filterOnly) feed.replaceChildren();
  more.hidden = true;
  if (!filterOnly) communityStatus('Loading community…');

  try {
    if (!supabaseClient) throw new Error('Community is unavailable.');
    if (view === 'blocked') {
      const {data} = await communityData(supabaseClient.rpc('benza_community_blocked_collectors'));
      if (!communityCurrent(request, userId)) return;
      communityStatus(data.length ? '' : 'You haven’t blocked any collectors.');
      const list = communityElement('section', 'communityCommentList');
      list.append(communityElement('h3', '', 'Blocked collectors'));
      for (const collector of data) {
        const row = communityElement('div', 'communityBlockedRow');
        const button = communityButton('Unblock', () => unblockBullionCollector(collector));
        button.setAttribute('aria-label', 'Unblock ' + collector.display_name);
        row.append(communityElement('strong', '', collector.display_name), button);
        list.append(row);
      }
      if (data.length) feed.append(list);
      return;
    }
    const [profile, membership] = userId ? await Promise.all([
      communityData(supabaseClient.from('community_profiles').select('id,display_name').eq('id', userId).maybeSingle()),
      communityData(supabaseClient.from('community_moderators').select('user_id').eq('user_id', userId).maybeSingle())
    ]) : [{data:null}, {data:null}];
    if (!communityCurrent(request, userId)) return;
    bullionCommunity.account = userId;
    bullionCommunity.profile = profile.data;
    bullionCommunity.moderator = !!membership.data;
    communityNode('communityReviewTab').hidden = !bullionCommunity.moderator;
    if (view === 'review' && !bullionCommunity.moderator) return;

    // Moderators still need access to blocked content in the review queue.
    const blocked = bullionCommunity.moderator && view !== 'review'
      ? await communityData(supabaseClient.from('community_blocks').select('blocked_id').eq('blocker_id', userId))
      : {data:[]};
    if (!communityCurrent(request, userId)) return;
    const blockedIds = blocked.data.map(row => row.blocked_id);
    if (view === 'people') {
      communityStatus('');
      feed.append(renderCommunitySearch(userId, blockedIds));
      return;
    }
    if (view === 'profile' && blockedIds.includes(author)) {
      communityStatus('This collector profile is unavailable.');
      return;
    }

    let reports = [];
    let commentFlags = [];
    let groupReports = [];
    let query = supabaseClient.from('community_posts')
      .select('id,author_id,metal,item_type,caption,photo_path,public_photo_path,status,created_at,published_at,review_reason,community_profiles(id,display_name,avatar_style,avatar_initials),community_likes(count),community_comments(count)');
    if (view === 'mine') {
      query = query.eq('author_id', userId);
    } else if (view === 'review') {
      const [result, flags] = await Promise.all([
        communityData(supabaseClient.from('community_reports')
          .select('post_id,reason,community_posts!inner(status)').is('resolved_at', null)
          .eq('community_posts.status', 'approved').limit(100)),
        !append ? communityData(supabaseClient.from('community_comment_flags')
          .select('id,comment_id,reason,community_comments!inner(id,body,community_profiles(id,display_name,avatar_style,avatar_initials),community_posts!inner(caption,status))')
          .is('resolved_at', null).eq('community_comments.community_posts.status', 'approved')
          .order('created_at').limit(100)) : {data:[]}
      ]);
      if (!append) {
        const result = await supabaseClient.from('collector_group_reports').select('id,group_name,message_id,message_body,reason')
          .is('resolved_at',null).order('created_at').limit(100);
        if (!communityCurrent(request,userId)) return;
        if (result.error) feed.append(communityElement('p','communityStatus','Group reports could not be loaded.'));
        else groupReports = result.data;
      }
      commentFlags = flags.data;
      reports = result.data || [];
      const reportedIds = [...new Set(reports.map(report => report.post_id))];
      query = reportedIds.length
        ? query.or('status.eq.pending,id.in.(' + reportedIds.join(',') + ')')
        : query.eq('status', 'pending');
    } else {
      query = query.eq('status', 'approved');
      if (view === 'conversation') query = query.eq('id', bullionCommunity.alertPost);
      if (view === 'discover') {
        if (discoverMetal) query = query.eq('metal', discoverMetal.toLowerCase());
        if (discoverType) query = query.eq('item_type', discoverType);
      }
      if (view === 'profile') query = query.eq('author_id', author);
      if (view === 'following') {
        const result = await communityData(supabaseClient.from('community_follows').select('followed_id').eq('follower_id', userId));
        const followed = result.data.map(row => row.followed_id);
        if (!followed.length) {
          if (communityCurrent(request, userId)) communityStatus('Follow a collector from Discover to see their posts here.');
          return;
        }
        query = query.in('author_id', followed);
      }
    }

    if (view === 'mine' || view === 'profile') {
      if (postType === 'discussions') query = query.eq('item_type', 'Discussion');
      if (postType === 'photos') query = query.in('item_type', communityPhotoTypes);
    }
    query = filterCommunityBlockedCollectors(query, 'author_id', blockedIds);
    query = filterCommunityBlockedCollectors(query, 'community_comments.author_id', blockedIds);
    const dateColumn = view === 'mine' || view === 'review' ? 'created_at' : 'published_at';
    const offset = append ? page * communityPageSize : 0;
    const {data: results} = await communityData(query.order(dateColumn, {ascending: view === 'review'})
      .order('id').range(offset, offset + communityPageSize));
    const posts = results.slice(0, communityPageSize);
    const photoPosts = posts.filter(post => post.item_type !== 'Discussion');
    const authors = [...new Set(posts.map(post => post.author_id))];
    if (author && !authors.includes(author)) authors.push(author);
    const [likeRows, followRows, photos, profileCard] = await Promise.all([
      userId && posts.length ? communityData(supabaseClient.from('community_likes').select('post_id')
        .eq('user_id', userId).in('post_id', posts.map(post => post.id))) : {data:[]},
      userId && authors.length ? communityData(supabaseClient.from('community_follows').select('followed_id')
        .eq('follower_id', userId).in('followed_id', authors)) : {data:[]},
      photoPosts.length ? supabaseClient.storage.from('bullion-community').createSignedUrls(photoPosts.map(communityPhotoPath), 120) : {data:[]},
      !append && !filterOnly && (view === 'profile' || view === 'mine')
        ? getBullionProfile(view === 'mine' ? userId : author, blockedIds)
        : null
    ]);
    if (!communityCurrent(request, userId)) return;

    if (filterOnly) {
      feed.querySelectorAll('.communityPost,.communityMyPostsEmpty,.communityFilterRetry').forEach(node => node.remove());
    }
    const photoCards = view === 'review' && !append ? await avatarReviewCards(userId) : [];
    if (!communityCurrent(request, userId)) return;
    for (const card of photoCards) feed.append(card);
    if (groupReports.length) feed.append(renderGroupReports(groupReports));
    if (commentFlags.length) feed.append(renderFlaggedBullionComments(commentFlags));
    if (profileCard) {
      if (view === 'profile' && author !== userId) {
        const selected = followRows.data.some(row => row.followed_id === author);
        const follow = communityButton(selected ? 'Unfollow' : 'Follow', () =>
          updateBullionFollow({author_id:author}, follow.getAttribute('aria-pressed') === 'true', follow), 'communityRowFollow');
        follow.dataset.followAuthor = author;
        follow.dataset.activeLabel = 'Unfollow';
        follow.setAttribute('aria-pressed', selected);
        profileCard.querySelector('.communityProfileHead').append(follow,
          communityButton('Block collector', () => blockBullionCollector(author), 'communityProfileAction'));
      }
      feed.append(profileCard);
    }
    const showProfilePosts = view === 'mine' || (view === 'profile' && (profileCard || filterOnly));
    if (!append && showProfilePosts) {
      if (!filterOnly) feed.append(renderCommunityProfilePostFilters(view, postType));
      if (!posts.length) {
        const emptyMessages = view === 'mine' ? {
          all:'You haven’t submitted a post yet.',
          discussions:'You haven’t submitted a discussion yet.',
          photos:'You haven’t submitted a photo post yet.'
        } : {
          all:'No published posts from this collector yet.',
          discussions:'No published discussions from this collector yet.',
          photos:'No published photo posts from this collector yet.'
        };
        const empty = communityElement('p', 'communityStatus communityMyPostsEmpty', emptyMessages[postType]);
        empty.setAttribute('role', 'status');
        feed.append(empty);
      }
    }
    const liked = new Set(likeRows.data.map(row => row.post_id));
    const followed = new Set(followRows.data.map(row => row.followed_id));
    const signed = new Map((photos.data || []).map(photo => [photo.path, photo.signedUrl]));
    for (const post of posts) {
      feed.append(renderBullionPost(post, signed.get(communityPhotoPath(post)), liked, followed, reports, blockedIds));
    }
    communityStatus(photoCards.length || posts.length || groupReports.length || commentFlags.length || append || showProfilePosts ? '' : {
      conversation:'This conversation is no longer available.',
      discover:discoverMetal || discoverType ? 'No posts match these filters.' : 'No published posts yet. Start a bullion discussion or share a photo.',
      following:'No approved posts from collectors you follow yet.',
      review:'The review queue is clear.',
      profile:'This collector profile is unavailable.'
    }[view]);
    bullionCommunity.page = offset / communityPageSize + 1;
    more.hidden = results.length <= communityPageSize;
  } catch (error) {
    if (communityCurrent(request, userId)) {
      communityStatus('Couldn’t load the gallery. Try again.');
      if (append) more.hidden = false;
      else if (filterOnly) {
        feed.querySelector('.communityFilterRetry')?.remove();
        feed.append(communityButton('Retry filter', () => loadBullionGallery(false, true), 'communityFilterRetry'));
      } else feed.append(communityButton('Try again', () => loadBullionGallery()));
    }
    console.warn('Bullion Community load failed:', error);
  } finally {
    if (request === bullionCommunity.request) bullionCommunity.loading = false;
  }
}

function communityInitials(name) {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map(word => Array.from(word)[0].toLocaleUpperCase()).join('') || 'BB';
}

function renderCommunityProfilePostFilters(view, selected) {
  const ownProfile = view === 'mine';
  const filterKey = ownProfile ? 'myPostType' : 'profilePostType';
  const section = communityElement('section', 'communityMyPostsHeader');
  const heading = communityElement('h3', 'communityProfilePostsHeading', ownProfile ? 'My posts' : 'Posts');
  const filters = communityElement('div', 'communityMyPostFilters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', ownProfile ? 'Filter my posts' : 'Filter posts');
  for (const [type, label] of [['all','All'], ['discussions','Discussions'], ['photos','Photos']]) {
    const button = communityButton(label, () => {
      if (bullionCommunity.view !== view || bullionCommunity[filterKey] === type) return;
      bullionCommunity[filterKey] = type;
      for (const option of filters.children) option.setAttribute('aria-pressed', option === button);
      void loadBullionGallery(false, true);
    }, 'communityMyPostFilter');
    button.setAttribute('aria-pressed', String(selected === type));
    filters.append(button);
  }
  section.append(heading, filters);
  return section;
}

async function getBullionProfile(authorId, blockedIds) {
  const isOwner = currentUser?.id === authorId;
  const [profile, posts, followers, following, likes] = await Promise.all([
    communityData(supabaseClient.from('community_profiles').select('id,display_name,bio,avatar_style,avatar_initials').eq('id', authorId).maybeSingle()),
    communityData(supabaseClient.from('community_posts').select('id', {count:'exact', head:true})
      .eq('author_id', authorId).eq('status', 'approved')),
    communityData(filterCommunityBlockedCollectors(supabaseClient.from('community_follows').select('follower_id', {count:'exact', head:true}).eq('followed_id', authorId), 'follower_id', blockedIds)),
    communityData(filterCommunityBlockedCollectors(supabaseClient.from('community_follows').select('followed_id', {count:'exact', head:true}).eq('follower_id', authorId), 'followed_id', blockedIds)),
    communityData(supabaseClient.from('community_likes').select('post_id,community_posts!inner(author_id,status)', {count:'exact', head:true})
      .eq('community_posts.author_id', authorId).eq('community_posts.status', 'approved'))
  ]);
  if (!profile.data && !isOwner) return null;
  const card = communityElement('section', 'communityProfile');
  const header = communityElement('div', 'communityProfileHead');
  const identity = communityElement('div', 'communityProfileIdentity');
  const name = profile.data?.display_name || 'Your collector profile';
  const avatar = communityAvatar(profile.data?.display_name ? {...profile.data,id:isOwner ? authorId : null} : {display_name:accountDisplayName()});
  if (!isOwner) void addAvatarReport(card, avatar, authorId, currentUser?.id);
  const photoLink = communityButton('', async () => {
    const viewer = currentUser?.id;
    if (!viewer || !avatar.querySelector('img')) return;
    communityAvatarPhotoUrls.delete(viewer + ':' + authorId);
    const url = await communityAvatarPhotoUrl(viewer, authorId);
    if (!url || currentUser?.id !== viewer || !card.isConnected) return;
    const image = new Image();
    image.alt = name + ' profile photo';
    image.src = url;
    try { await image.decode(); } catch { return; }
    if (currentUser?.id === viewer && card.isConnected) openCommunityPhoto(image);
  }, 'communityAvatarLink');
  photoLink.setAttribute('aria-label', 'Enlarge ' + name + ' profile photo');
  photoLink.append(avatar);
  identity.append(photoLink, communityElement('h3', '', name));
  header.append(identity);
  if (isOwner) {
    const settings = communityButton('', () => openCommunityProfileSettings(authorId), 'communityReaction communitySettingsCog');
    settings.setAttribute('aria-label', 'Community settings');
    settings.setAttribute('aria-haspopup', 'dialog');
    const settingsIcon = document.querySelector('#homeSettingsButton svg');
    if (settingsIcon) settings.append(settingsIcon.cloneNode(true));
    const bell = communityReactionButton('M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9ZM10 20a2 2 0 0 0 4 0', '', () => openCommunityList('Activity'));
    bell.classList.add('communityBell');
    bell.dataset.activityOwner = authorId;
    bell.lastChild.className = 'communityUnread';
    bell.lastChild.hidden = true;
    void refreshCommunityBadge(bell);
    bell.setAttribute('aria-label', 'Community activity');
    const actions = communityElement('div', 'communityProfileActions');
    actions.append(bell, settings);
    header.append(actions);
  }
  const stats = communityElement('dl', 'communityProfileStats');
  for (const [label, count] of [
    ['Published posts', posts.count], ['Followers', followers.count],
    ['Following', following.count], ['Likes received', likes.count]
  ]) {
    const stat = communityElement('div');
    const value = communityElement('dd', '', (count ?? 0).toLocaleString());
    if (label === 'Likes received') {
      value.dataset.communityLikesFor = authorId;
      value.dataset.count = String(count ?? 0);
    }
    stat.append(communityElement('dt', '', label), value);
    if (['Followers','Following'].includes(label)) {
      const button = communityButton('', () => openCommunityList(label, authorId, blockedIds), 'communityStatLink');
      button.setAttribute('aria-label', label + ', ' + (count ?? 0));
      if (label === 'Followers') button.dataset.followersFor = authorId;
      if (label === 'Following') button.dataset.followingFor = authorId;
      value.replaceChildren(button);
      button.textContent = (count ?? 0).toLocaleString();
    }

    stats.append(stat);
  }
  card.append(header);
  if (isOwner) {
    const edit = communityButton('Edit profile', () => editBullionProfile(authorId, profile.data), 'communityPrimary communityEditPill');
    edit.style.marginTop = '12px';
    card.append(edit);
    void communityAvatarPhotosAvailable().then(enabled => {
      if (enabled && currentUser?.id === authorId) edit.textContent = 'Edit profile & photo';
    });
  }
  if (profile.data?.bio) card.append(communityElement('p', 'communityBio', profile.data.bio));
  card.append(stats);
  return card;
}

const communityAvatarPhotoUrls = new Map();
let avatarPhotoCapability;
function communityAvatarPhotosAvailable(refresh = false) {
  const viewer = currentUser?.id;
  if (!supabaseClient || !viewer || currentUser.is_anonymous) return Promise.resolve(false);
  if (refresh || avatarPhotoCapability?.viewer !== viewer) {
    const result = Promise.resolve().then(() => supabaseClient.rpc('benza_profile_photos_enabled'))
      .then(({data, error}) => !error && data === true).catch(() => false)
      .then(enabled => {
        if (!enabled && avatarPhotoCapability?.result === result) avatarPhotoCapability = null;
        return enabled && currentUser?.id === viewer && !currentUser.is_anonymous;
      });
    avatarPhotoCapability = {viewer, result};
  }
  return avatarPhotoCapability.result;
}

function communityAvatarPhotoUrl(viewer, id) {
  const key = viewer + ':' + id;
  const cached = communityAvatarPhotoUrls.get(key);
  if (cached?.expires > Date.now()) return cached.url;
  if (communityAvatarPhotoUrls.size >= 250) communityAvatarPhotoUrls.clear();
  const url = communityAvatarPhotosAvailable().then(async enabled => {
    if (!enabled || currentUser?.id !== viewer) return null;
    const {data, error} = await supabaseClient.storage.from('bullion-profile-photos').createSignedUrl(id + '/avatar.jpg', 120);
    return error ? null : data?.signedUrl;
  }).catch(() => null);
  communityAvatarPhotoUrls.set(key, {url, expires: Date.now() + 90000});
  return url;
}

function openCollectorProfile(id) {
  if (!id) return;
  if (communityNode('communityPanel').hidden) openBullionNewsSection('community');
  void showBullionGallery(id === currentUser?.id ? 'mine' : 'profile', id);
}

function communityAvatarLink(profile) {
  const link = communityButton('', () => openCollectorProfile(profile.id), 'communityAvatarLink');
  link.setAttribute('aria-label', 'Open ' + (profile.display_name || 'collector') + ' profile');
  link.append(communityAvatar(profile));
  return link;
}

function communityAvatar(profile, avatar = communityElement('span', 'communityAvatar')) {
  avatar.setAttribute('aria-hidden', 'true');
  const metal = profile?.avatar_style;
  if (communityAvatarMetals.includes(metal)) avatar.dataset.metal = metal;
  else delete avatar.dataset.metal;
  avatar.textContent = profile?.avatar_initials || communityInitials(profile?.display_name || '');
  const viewer = currentUser?.id;
  const id = profile?.id;
  avatar.dataset.photoProfile = id || '';
  if (viewer && id) void communityAvatarPhotoUrl(viewer, id).then(url => {
    if (!url || currentUser?.id !== viewer || avatar.dataset.photoProfile !== id) return;
    const photo = communityElement('img');
    photo.alt = '';
    photo.decoding = 'async';
    photo.addEventListener('load', () => {
      if (avatar.dataset.photoProfile === id && currentUser?.id === viewer) avatar.replaceChildren(photo);
    }, {once:true});
    photo.src = url;
  });
  return avatar;
}

async function cropCommunityAvatar(file) {
  if (!file || file.size > 25 * 1024 * 1024) throw new Error('Invalid photo');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return await new Promise(resolve => {
      const dialog = communityElement('dialog','communityAvatarCrop');
      dialog.setAttribute('aria-label','Crop profile photo');
      const canvas = communityElement('canvas');
      canvas.width = canvas.height = 512;
      canvas.setAttribute('aria-label','Circular crop preview');
      const ctx = canvas.getContext('2d');
      const range = (label,min,max,value,step) => {
        const input = communityElement('input');
        input.type='range'; input.min=min; input.max=max; input.value=value; input.step=step;
        input.addEventListener('input',draw);
        return {input,field:communityFormField(label,input)};
      };
      const zoom=range('Zoom',1,4,1,0.01);
      const horizontal=range('Horizontal position',0,100,50,1);
      const vertical=range('Vertical position',0,100,50,1);
      function crop() {
        const side=Math.min(image.naturalWidth,image.naturalHeight)/Number(zoom.input.value);
        return [(image.naturalWidth-side)*Number(horizontal.input.value)/100,(image.naturalHeight-side)*Number(vertical.input.value)/100,side];
      }
      function draw() {
        const [x,y,side]=crop();
        ctx.fillStyle='#fff';ctx.fillRect(0,0,512,512);
        ctx.drawImage(image,x,y,side,side,0,0,512,512);
        ctx.fillStyle='rgba(0,0,0,.65)';
        ctx.beginPath();ctx.rect(0,0,512,512);ctx.arc(256,256,254,0,Math.PI*2,true);ctx.fill('evenodd');
        ctx.strokeStyle='#ecc17b';ctx.lineWidth=3;
        ctx.beginPath();ctx.arc(256,256,254,0,Math.PI*2);ctx.stroke();
      }
      let drag=null;
      canvas.addEventListener('pointerdown',event=>{
        drag={x:event.clientX,y:event.clientY,h:Number(horizontal.input.value),v:Number(vertical.input.value)};
        canvas.setPointerCapture(event.pointerId);
      });
      canvas.addEventListener('pointermove',event=>{
        if(!drag)return;
        const [,,side]=crop(),size=canvas.clientWidth||1,w=image.naturalWidth-side,h=image.naturalHeight-side;
        if(w>0)horizontal.input.value=Math.max(0,Math.min(100,drag.h-(event.clientX-drag.x)*side/size/w*100));
        if(h>0)vertical.input.value=Math.max(0,Math.min(100,drag.v-(event.clientY-drag.y)*side/size/h*100));
        draw();
      });
      for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{drag=null;});
      let result=null;
      const cancel=communityButton('Cancel',()=>dialog.close());
      const use=communityButton('Use photo',()=>{
        use.disabled=cancel.disabled=true;
        const output=document.createElement('canvas');output.width=output.height=384;
        const [x,y,side]=crop(),context=output.getContext('2d',{alpha:false});
        context.fillStyle='#fff';context.fillRect(0,0,384,384);
        context.drawImage(image,x,y,side,side,0,0,384,384);
        output.toBlob(blob=>{result=blob;dialog.close();},'image/jpeg',0.9);
      },'communityPrimary');
      const actions=communityElement('div','communityAvatarCropActions');actions.append(cancel,use);
      dialog.append(communityElement('h3','','Crop profile photo'),communityElement('p','','Drag or use the sliders to position your photo inside the circle.'),canvas,zoom.field,horizontal.field,vertical.field,actions);
      dialog.addEventListener('close',()=>{dialog.remove();resolve(result);},{once:true});
      document.body.append(dialog);dialog.showModal();draw();
    });
  } finally {URL.revokeObjectURL(url);}
}

async function editBullionProfile(authorId, profile) {
  if (currentUser?.id !== authorId) return;
  const photosEnabled = await communityAvatarPhotosAvailable(true);
  const hadProfile = !!profile;
  if (currentUser?.id !== authorId) return;
  const name = communityElement('input');
  name.value = profile?.display_name || '';
  name.required = true;
  name.minLength = 2;
  name.maxLength = 32;
  name.pattern = '.*\\S.*\\S.*';
  const initials = communityElement('input');
  initials.value = profile?.avatar_initials || '';
  initials.maxLength = 3;
  initials.pattern = '[A-Za-z0-9]{1,3}';
  initials.placeholder = 'Auto';
  const initialsField = communityFormField('Custom initials (optional)', initials);
  const avatarPicker = communityElement('div', 'communityAvatarPicker');
  avatarPicker.setAttribute('role', 'group');
  avatarPicker.setAttribute('aria-label', 'Avatar finish');
  let avatarStyle = profile?.avatar_style || 'initials';
  const bio = communityElement('textarea');
  bio.value = profile?.bio || '';
  bio.maxLength = 160;
  bio.rows = 3;
  bio.placeholder = 'What do you enjoy collecting?';
  name.autocomplete = 'nickname';
  name.placeholder = 'Your collector name';
  const preview = communityElement('div', 'communityProfilePreview');
  const avatar = communityElement('span', 'communityAvatar');
  avatar.setAttribute('aria-hidden', 'true');
  const identity = communityElement('div', 'communityPreviewIdentity');
  const previewName = communityElement('strong');
  const photo = communityElement('input');
  photo.type = 'file';
  photo.accept = 'image/*';
  photo.hidden = true;
  const choose = communityReactionButton('M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0', 'Add photo', () => photo.click());
  choose.className = 'communityChooseAvatar';
  const feedback = communityElement('p', 'communityProfileHint');
  feedback.setAttribute('role','status');
  let savedImage = null, selectedImage = null, picture = null, removePhoto = false;
  let localURL = '', processing = false;
  const toggle = communityButton('Use initials', () => {
    removePhoto = !removePhoto;
    updatePreview();
  }, 'communityToggleAvatar');
  const actions = communityElement('div', 'communityAvatarActions');
  actions.append(choose, toggle, photo);
  const bioCount = communityElement('span', 'communityBioCount');
  identity.append(previewName);
  if (photosEnabled) identity.append(actions);
  else if (!currentUser.is_anonymous) {
    identity.append(communityElement('p', 'communityProfileHint', 'Photos unavailable. Reopen Edit profile to retry. Your initials will still show.'));
  }
  preview.append(avatar, identity);
  const bioField = communityFormField('Bio (optional)', bio);
  bioCount.id = 'communityProfileBioCount';
  bio.setAttribute('aria-describedby', bioCount.id);
  bioField.append(bioCount);
  function updatePreview() {
    const displayName = name.value.trim();
    const image = !removePhoto && (selectedImage || savedImage);
    const auto = communityInitials(displayName || accountDisplayName());
    initials.placeholder = auto;
    if (image) avatar.replaceChildren(image);
    else communityAvatar({avatar_style:avatarStyle, avatar_initials:initials.value.toUpperCase() || auto}, avatar);
    choose.lastChild.textContent = image ? 'Change photo' : 'Add photo';
    toggle.hidden = !(selectedImage || savedImage);
    toggle.textContent = removePhoto ? 'Undo' : 'Use initials';
    feedback.textContent = processing ? 'Preparing photo…' : removePhoto ? 'Save changes to use your initials instead.' :
      selectedImage ? 'Save changes to update your photo.' : image ? 'Visible to signed-in collectors.' : 'A photo is optional. Your initials show by default.';
    for (const sample of avatarPicker.querySelectorAll('.communityAvatar')) sample.textContent = initials.value || auto;
    for (const choice of avatarPicker.children) choice.setAttribute('aria-pressed', String(choice.dataset.style === avatarStyle));
    previewName.textContent = displayName || 'Your collector name';

    bioCount.textContent = bio.value.length + ' / ' + bio.maxLength;
  }
  for (const style of ['initials', ...communityAvatarMetals]) {
    const label = style === 'initials' ? 'Classic' : style[0].toUpperCase() + style.slice(1);
    const choice = communityButton('', () => { avatarStyle = style; updatePreview(); }, 'communityAvatarChoice');
    choice.dataset.style = style;
    choice.append(communityAvatar({display_name:'Aa', avatar_style:style, avatar_initials:'Aa'}), communityElement('span', '', label));
    avatarPicker.append(choice);
  }
  initials.addEventListener('input', () => {
    initials.value = initials.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    updatePreview();
  });
  name.addEventListener('input', updatePreview);
  bio.addEventListener('input', updatePreview);
  updatePreview();
  const dialog = communityNode('communityDialog');
  const active = () => preview.isConnected && dialog.open && currentUser?.id === authorId;
  if (photosEnabled && profile) void communityAvatarPhotoUrl(authorId, authorId).then(url => {
    if (!url || !active()) return;
    const image = new Image();
    image.alt = '';
    image.onload = () => {
      if (active()) { savedImage = image; updatePreview(); }
    };
    image.src = url;
  });
  photo.onchange = async () => {
    const file = photo.files[0];
    if (!file || !active()) return;
    photo.value = '';
    processing = choose.disabled = toggle.disabled = true;
    updatePreview();
    let failed = false;
    try {
      const jpeg = await cropCommunityAvatar(file);
      if (!jpeg) return;
      if (!active()) return;
      if (localURL) URL.revokeObjectURL(localURL);
      localURL = URL.createObjectURL(jpeg);
      selectedImage = new Image();
      selectedImage.alt = '';
      selectedImage.src = localURL;
      picture = jpeg;
      removePhoto = false;
    } catch {
      failed = true;
    } finally {
      processing = choose.disabled = toggle.disabled = false;
      updatePreview();
      if (failed) feedback.textContent = 'Could not open that image. Choose another photo under 25 MB.';
    }
  };
  dialog.addEventListener('close', () => {
    if (localURL) URL.revokeObjectURL(localURL);
  }, {once:true});
  const fields = [
    preview, ...(photosEnabled ? [feedback] : []),
    communityFormField('Display name', name), initialsField,
    communityElement('p', 'communityAvatarFinishLabel', 'Initials finish'), avatarPicker, bioField
  ];
  openCommunityDialog('Edit community profile', fields, 'Save changes', async () => {
    if (processing) throw new Error('Wait for the photo preview before saving.');
    if (currentUser?.id !== authorId) throw new Error('Sign in again to update your profile.');
    const values = {display_name:name.value.trim(), bio:bio.value.trim(), avatar_style:avatarStyle, avatar_initials:initials.value.toUpperCase()};
    const profiles = supabaseClient.from('community_profiles');
    const write = profile ? profiles.update(values).eq('id', authorId) : profiles.insert({id:authorId, ...values});
    await communityData(write.select('id').single());
    // A retry after a failed upload should update the newly created profile.
    profile = values;
    if (photosEnabled && (removePhoto ? hadProfile : picture)) {
      if (currentUser?.id !== authorId) throw new Error('Sign in again to update your profile photo.');
      const bucket = supabaseClient.storage.from('bullion-profile-photos');
      const path = authorId + '/avatar.jpg';
      await communityData(!removePhoto
        ? bucket.upload(path, picture, {contentType:'image/jpeg', upsert:true, cacheControl:'60'})
        : bucket.remove([path]));
      communityAvatarPhotoUrls.delete(authorId + ':' + authorId);
    }
    return 'Community profile saved.';
  });
}

function renderBullionPost(post, photoUrl, liked, followed, reports, blockedIds) {
  const article = communityElement('article', 'communityPost');
  const heading = communityElement('div', 'communityPostHead');
  const name = post.community_profiles?.display_name || 'Collector';
  const identity = communityElement('div', 'communityPostIdentity');
  const avatar = communityAvatarLink({...post.community_profiles,id:post.author_id,display_name:name});
  const author = communityElement('div', 'communityPostByline');
  author.append(communityButton(name, () => openCollectorProfile(post.author_id), 'communityAuthor'));
  identity.append(avatar, author);
  const discussion = post.item_type === 'Discussion';
  article.classList.toggle('communityDiscussion', discussion);
  const label = discussion ? 'Discussion' : post.metal[0].toUpperCase() + post.metal.slice(1) + ' · ' + communityItemTypeLabel(post.item_type);
  const category = communityElement('span', 'communityPostCategory', label);
  if (!discussion) category.dataset.metal = post.metal;
  const metadata = communityElement('div', 'communityPostMetadata');
  metadata.append(category);
  const timestamp = post.published_at || post.created_at;
  const date = new Date(timestamp);
  if (timestamp && Number.isFinite(date.getTime())) {
    const day = date.toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'});
    const clock = date.toLocaleTimeString(undefined, {hour:'numeric', minute:'2-digit'});
    const time = communityElement('time', '', day + ' · ' + clock);
    time.dateTime = timestamp;
    metadata.append(time);
  }
  heading.append(identity, metadata);
  article.append(heading);

  if (photoUrl) {
    const photo = communityElement('img', 'communityPhoto');
    photo.src = photoUrl;
    photo.alt = post.metal + ' ' + communityItemTypeLabel(post.item_type).toLowerCase() + ' shared by ' + name;
    photo.referrerPolicy = 'no-referrer';
    photo.decoding = 'async';
    const preview = communityButton('', () => openCommunityPhoto(photo), 'communityPhotoButton');
    preview.setAttribute('aria-label', 'Enlarge photo of ' + photo.alt);
    preview.append(photo);
    article.append(preview);
  } else if (post.item_type !== 'Discussion' && (post.status === 'pending' || post.status === 'approved')) {
    article.append(communityElement('p', 'communityPhotoStatus', 'Photo unavailable'));
  }
  const body = communityElement('div', 'communityPostBody');
  const actions = communityElement('div', 'communityPostActions');
  const options = communityOptions('Post options');
  let comments;
  body.append(communityElement('p', 'communityPostCaption', post.caption));
  if (post.status !== 'approved') body.append(communityElement('p', 'communityBadge',
    post.status === 'pending' ? 'Awaiting review' : post.status === 'declined' ? 'Declined' : 'Removed'));
  if (post.status === 'declined' && post.review_reason) body.append(communityElement('p', 'communityBadge', post.review_reason));
  if (post.status === 'approved') {
    const selected = liked.has(post.id);
    const count = post.community_likes?.[0]?.count || 0;
    const heart = communityReactionButton('M20.8 4.6a5.2 5.2 0 0 0-7.4 0L12 6l-1.4-1.4a5.2 5.2 0 0 0-7.4 7.4l1.4 1.4L12 21l7.4-7.6 1.4-1.4a5.2 5.2 0 0 0 0-7.4Z',
      count, () => toggleBullionLike(post, heart));
    heart.setAttribute('aria-pressed', selected);
    heart.setAttribute('aria-label', selected ? 'Unlike post' : 'Like post');
    comments = renderBullionComments(post, post.community_comments?.[0]?.count || 0, blockedIds);
    actions.append(heart, comments.toggle);
    if (post.author_id !== currentUser?.id) {
      const follows = followed.has(post.author_id);
      const follow = communityButton(follows ? 'Following' : 'Follow',
        () => updateBullionFollow(post, follow.getAttribute('aria-pressed') === 'true', follow), 'communityRowFollow');
      follow.dataset.followAuthor = post.author_id;
      follow.setAttribute('aria-pressed', follows);
      identity.append(follow);
      options.append(communityButton('Report', () => reportBullionPost(post)),
        communityButton('Block', () => blockBullionCollector(post.author_id)));
    }
  }
  if (post.author_id === currentUser?.id) options.append(communityButton('Delete my post', () => deleteBullionPost(post)));
  if (post.status === 'approved' && bullionCommunity.moderator) {
    options.append(communityButton('Remove as moderator', () => moderateBullionPost(post, 'removed')));
  }
  if (bullionCommunity.view === 'review' && bullionCommunity.moderator) {
    if (post.status === 'pending') {
      const approve = communityButton('Approve', () => moderateBullionPost(post, 'approved'), 'communityPrimary');
      approve.disabled = post.item_type !== 'Discussion' && !photoUrl;
      actions.append(approve, communityButton('Decline', () => moderateBullionPost(post, 'declined')));
    }
    const reasons = reports.filter(report => report.post_id === post.id).map(report => report.reason);
    if (reasons.length) {
      body.append(communityElement('p', 'communityBadge', 'Reports: ' + reasons.join(', ')));
      actions.append(communityButton('Resolve and keep post', () => resolveBullionReports(post.id)));
    }
  }
  if (options.childElementCount > 1) actions.append(options);
  body.append(actions);
  if (comments) body.append(comments.thread);
  article.append(body);
  return article;
}

function renderBullionComments(post, count, blockedIds) {
  const thread = communityElement('section', 'communityComments');
  thread.id = 'communityComments-' + post.id;
  thread.hidden = true;
  const toggle = communityReactionButton('M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.7 8.7 0 0 1-4.1-1L3 21l1.8-5.1A8.5 8.5 0 1 1 21 11.5Z', count, () => {
    thread.hidden = !thread.hidden;
    toggle.setAttribute('aria-expanded', String(!thread.hidden));
    if (!thread.hidden) void loadComments();
  });
  toggle.setAttribute('aria-controls', thread.id);
  toggle.setAttribute('aria-expanded', 'false');
  function updateCommentCount() {
    toggle.lastElementChild.textContent = String(count);
    toggle.setAttribute('aria-label', count === 1 ? '1 comment' : count + ' comments');
  }
  updateCommentCount();
  const list = communityElement('div', 'communityCommentList');
  const status = communityElement('p', 'communityCommentStatus');
  status.setAttribute('role', 'status');
  const previewSize = 2;
  let request = 0;
  let replyTarget = null;
  const expanded = new Map();
  const pageSizes = new Map();
  const focusPath = new Map();
  const focusId = bullionCommunity.view === 'conversation' && bullionCommunity.alertPost === post.id ? bullionCommunity.alertComment : null;
  if (focusId) queueMicrotask(async () => {
    if (!thread.isConnected) return;
    let id = focusId;
    const seen = new Set();
    try {
      while (id && !seen.has(id)) {
        seen.add(id);
        const {data} = await communityData(supabaseClient.from('community_comments')
          .select('id,parent_comment_id,author_id,body,created_at,community_profiles(id,display_name,avatar_style,avatar_initials),community_mentions(collector_id,label)')
          .eq('post_id',post.id).eq('id',id).maybeSingle());
        if (!data || blockedIds.includes(data.author_id) || !thread.isConnected) throw new Error();
        focusPath.set(data.parent_comment_id,data);
        id = data.parent_comment_id;
        if (id) expanded.set(id,true);
      }
      thread.hidden = false;
      toggle.setAttribute('aria-expanded','true');
      await loadComments();
      thread.querySelector('[data-alert-target]')?.scrollIntoView({block:'center'});
    } catch { if (thread.isConnected) communityStatus('This comment is no longer available.'); }
  });

  function commentQuery(parentId, columns, options) {
    let query = supabaseClient.from('community_comments').select(columns, options).eq('post_id', post.id);
    query = parentId ? query.eq('parent_comment_id', parentId) : query.is('parent_comment_id', null);
    return blockedIds.length ? query.or('author_id.is.null,author_id.not.in.(' + blockedIds.join(',') + ')') : query;
  }

  async function loadBranch(container, parentId, isCurrent, recipient) {
    const size = pageSizes.get(parentId) || previewSize;
    const {data} = await communityData(commentQuery(parentId,
      'id,author_id,body,created_at,community_profiles(id,display_name,avatar_style,avatar_initials),community_mentions(collector_id,label)')
      .order('created_at', {ascending:false}).order('id', {ascending:false}).limit(size + 1));
    if (!isCurrent()) return;
    const page = data.slice(0,size);
    const target = focusPath.get(parentId);
    if (target && !page.some(row => row.id === target.id)) page.push(target);
    const nodes = await Promise.all(page.map(async comment => {
      const branch = communityElement('div', 'communityCommentBranch');
      if (comment.id === focusId) branch.dataset.alertTarget = 'true';
      const editorSlot = communityElement('div');
      const reply = currentUser && bullionCommunity.profile ? () => selectReply(comment, editorSlot) : null;
      const actions = communityElement('div', 'communityCommentActions');
      branch.append(renderBullionComment(comment, reply, actions, recipient), editorSlot);
      if (replyTarget?.id === comment.id) editorSlot.append(form);
      const {count:children} = await communityData(commentQuery(comment.id, 'id', {count:'exact', head:true}));
      if (!children || !isCurrent()) return branch;
      const group = communityElement('div', 'communityReplies');
      group.id = 'communityReplies-' + comment.id;
      let open = expanded.get(comment.id) === true;
      let generation = 0;
      const button = communityButton('', () => {
        open = !open;
        expanded.set(comment.id, open);
        void sync();
      }, 'communityMoreComments');
      button.setAttribute('aria-controls', group.id);
      async function sync() {
        const token = ++generation;
        group.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        button.textContent = open ? 'Hide replies' : 'View ' + children + (children === 1 ? ' reply' : ' replies');
        if (!open) return;
        const active = () => isCurrent() && generation === token;
        try {
          await loadBranch(group, comment.id, active, parentId && comment.author_id ? comment.community_profiles?.display_name : null);
        } catch {
          if (active()) group.replaceChildren(communityButton('Retry loading replies', sync, 'communityMoreComments'));
        }
      }
      actions.append(button);
      branch.append(group);
      await sync();
      return branch;
    }));
    if (!isCurrent()) return;
    container.replaceChildren(...nodes);
    if (data.length > size) container.append(communityButton(parentId ? 'Show older replies' : 'Show older comments', () => {
      pageSizes.set(parentId, size + previewSize);
      void loadComments();
    }, 'communityMoreComments'));
    return nodes.length;
  }

  async function loadComments() {
    const version = ++request;
    const userId = currentUser?.id;
    const active = () => version === request && currentUser?.id === userId;
    status.textContent = 'Loading comments…';
    try {
      const visible = await loadBranch(list, null, active);
      if (active()) status.textContent = visible ? '' : 'No comments yet.';
    } catch {
      if (active()) status.textContent = 'Couldn’t load comments. Reopen the thread to try again.';
    }
  }

  thread.append(list, status);
  if (!currentUser || !bullionCommunity.profile) {
    thread.append(communityButton(currentUser ? 'Set up your profile to comment' : 'Sign in to comment', () => {
      if (communitySignIn('comment on a post')) editBullionProfile(currentUser.id, null);
    }));
    return {thread, toggle};
  }

  const form = communityElement('form', 'communityCommentForm');
  const field = communityElement('textarea');
  field.rows = 1;
  field.maxLength = 500;
  field.required = true;
  field.placeholder = 'Add a comment…';
  field.setAttribute('aria-label', 'Add a comment');
  const submit = communityElement('button', 'communityPrimary', 'Post');
  submit.type = 'submit';
  submit.setAttribute('aria-label', 'Post comment');
  const feedback = communityElement('p', 'communityCommentStatus');
  feedback.setAttribute('role', 'status');
  const context = communityElement('div', 'communityReplyContext');
  const cancel = communityButton('Cancel reply', () => selectReply(null), 'communityMoreComments');
  context.append(cancel);
  context.hidden = true;
  function selectReply(comment, slot = thread) {
    if (submit.disabled) return;
    replyTarget = comment;
    context.hidden = !comment;
    slot.append(form);
    field.placeholder = comment ? 'Reply to ' + (comment.community_profiles?.display_name || 'collector') + '…' : 'Add a comment…';
    field.setAttribute('aria-label', field.placeholder);
    submit.textContent = comment ? 'Reply' : 'Post';
    submit.setAttribute('aria-label', comment ? 'Post reply' : 'Post comment');
    field.focus();
  }
  const {picker,selected,closePicker} = attachCollectorMentionPicker(form,field,prefix =>
    supabaseClient.rpc('community_mention_candidates',{prefix}));
  form.append(context, field, submit, picker, feedback);
  form.onsubmit = async event => {
    event.preventDefault();
    const userId = currentUser?.id;
    const body = field.value.trim();
    if (!userId || !body || submit.disabled) return;
    submit.disabled = true;
    feedback.textContent = '';
    try {
      const targets = [...selected].filter(([token]) => body.includes(token)).map(([,id]) => id);
      if (targets.length) {
        await communityData(supabaseClient.rpc('community_post_with_mentions',
          {post:post.id, parent:replyTarget?.id || null, message:body, targets}));
      } else {
        await communityData(supabaseClient.from('community_comments')
          .insert({post_id:post.id, author_id:userId, body, parent_comment_id:replyTarget?.id || null}));
      }
      closePicker();
      selected.clear();
      if (replyTarget) expanded.set(replyTarget.id, true);
      thread.append(form);
      field.placeholder = 'Add a comment…';
      field.setAttribute('aria-label', 'Add a comment');
      replyTarget = null;
      context.hidden = true;
      submit.textContent = 'Post';
      submit.setAttribute('aria-label', 'Post comment');
      field.value = '';
      count++;
      updateCommentCount();
      void loadComments();
    } catch (error) {
      feedback.textContent = error.message?.includes('community_comment_content_allowed')
        ? 'Edit your comment to remove the abusive or explicit language.'
        : error.code === '23503' && replyTarget ? 'That comment is unavailable. Cancel the reply or choose another comment.'
        : error.code === '23514' ? 'Leave links and email addresses out of comments.' : 'Couldn’t post your comment. Try again.';
    } finally {
      submit.disabled = false;
    }
  };
  thread.append(form);
  return {thread, toggle};
}

function renderBullionComment(comment, onReply, actions, recipient) {
  const item = communityElement('article', 'communityComment communityCommentRow');
  const heading = communityElement('div', 'communityCommentText');
  if (!comment.author_id) {
    heading.append(communityElement('small', 'communityCommentTime', 'Comment removed'), actions);
    item.append(heading);
    return item;
  }
  const byline = communityElement('div', 'communityCommentByline');
  const profile = {...comment.community_profiles,id:comment.author_id};
  byline.append(communityAvatarLink(profile),communityButton(profile.display_name || 'Collector',()=>openCollectorProfile(profile.id),'communityAuthor'));
  const time = communityElement('time', 'communityCommentTime', new Date(comment.created_at).toLocaleString(undefined,
    {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'}));
  time.dateTime = comment.created_at;
  time.title = new Date(comment.created_at).toLocaleString();
  if (recipient) byline.append(communityElement('small', 'communityCommentTime', 'to ' + recipient));
  byline.append(time);
  heading.append(byline);
  if (currentUser) {
    const options = communityOptions('Comment options', 'communityCommentOptions');
    options.append(communityButton('Flag comment', () => {
      options.open = false;
      flagBullionComment(comment);
    }));
    if (comment.author_id !== currentUser.id) {
      options.append(communityButton('Block collector', () => {
        options.open = false;
        blockBullionCollector(comment.author_id);
      }));
    }
    if (comment.author_id === currentUser.id || bullionCommunity.moderator) {
      options.append(communityButton('Remove comment', () => {
        options.open = false;
        removeBullionComment(comment);
      }));
    }
    item.append(options);
  }
  const body = communityElement('p');
  const tags = [...(comment.community_mentions || [])].sort((a,b) => b.label.length - a.label.length);
  let cursor = 0;
  for (const match of comment.body.matchAll(/@/g)) {
    if (match.index < cursor) continue;
    const tag = tags.find(t => comment.body.startsWith(t.label, match.index + 1));
    if (!tag) continue;
    body.append(comment.body.slice(cursor, match.index), communityButton('@' + tag.label,
      () => showBullionGallery('profile', tag.collector_id), 'communityMentionLink'));
    cursor = match.index + tag.label.length + 1;
  }
  body.append(comment.body.slice(cursor));
  heading.append(body);
  if (onReply) actions.append(communityButton('Reply', () => onReply(comment), 'communityMoreComments'));
  heading.append(actions);
  item.prepend(heading);
  return item;
}

function flagBullionComment(comment) {
  if (!communitySignIn('flag a comment')) return;
  const reason = communitySelect(['Off topic','Privacy concern','Spam or promotion','Inappropriate content']);
  openCommunityDialog('Flag this comment', [communityFormField('Reason', reason)], 'Send flag', async () => {
    const {error} = await supabaseClient.from('community_comment_flags')
      .insert({comment_id:comment.id, reporter_id:currentUser.id, reason:reason.value});
    if (error?.code === '23505') return 'You already flagged this comment.';
    if (error) throw error;
    return 'Comment flagged for a moderator.';
  });
}

function removeBullionComment(comment) {
  openCommunityDialog('Remove this comment?', [], 'Remove comment', async () => {
    await communityData(supabaseClient.rpc('community_remove_comment', {target:comment.id}));
    return 'Comment removed.';
  });
}

function renderFlaggedBullionComments(flags) {
  const section = communityElement('section', 'communityCommentList');
  section.append(communityElement('h3', '', 'Flagged comments'));
  const comments = new Map();
  for (const flag of flags) {
    if (!flag.community_comments) continue;
    if (!comments.has(flag.comment_id)) comments.set(flag.comment_id, {comment:flag.community_comments, reasons:new Set(), flagIds:[]});
    const group = comments.get(flag.comment_id);
    group.reasons.add(flag.reason);
    group.flagIds.push(flag.id);
  }
  for (const {comment, reasons, flagIds} of comments.values()) {
    const card = communityElement('article', 'communityComment');
    card.append(communityElement('strong', '', comment.community_profiles?.display_name || 'Collector'),
      communityElement('p', '', comment.body),
      communityElement('p', 'communityBadge', 'On post “' + comment.community_posts.caption + '”'),
      communityElement('p', 'communityBadge', Array.from(reasons).join(' · ')));
    const actions = communityElement('div', 'communityPostActions');
    actions.append(communityButton('Remove comment', () => removeBullionComment(comment)),
      communityButton('Dismiss flags', () => {
        openCommunityDialog('Dismiss flags for this comment?', [], 'Dismiss flags', async () => {
          await communityData(supabaseClient.from('community_comment_flags')
            .update({resolved_at:new Date().toISOString()}).in('id', flagIds).is('resolved_at', null));
          return 'Flags dismissed.';
        });
      }));
    card.append(actions);
    section.append(card);
  }
  return section;
}

async function toggleBullionLike(post, button) {
  if (button.disabled || !communitySignIn('like bullion posts')) return;
  const userId = currentUser.id;
  const wasLiked = button.getAttribute('aria-pressed') === 'true';
  const countLabel = button.lastElementChild;
  const previousCount = Number(countLabel.textContent);
  const delta = wasLiked ? -1 : 1;
  function showLike(liked, count) {
    button.setAttribute('aria-pressed', String(liked));
    button.setAttribute('aria-label', liked ? 'Unlike post' : 'Like post');
    countLabel.textContent = String(Math.max(0, count));
  }

  button.disabled = true;
  showLike(!wasLiked, previousCount + delta);
  try {
    const target = supabaseClient.from('community_likes');
    const keys = {user_id:userId, post_id:post.id};
    await communityData(wasLiked ? target.delete().match(keys) : target.insert(keys));
    if (currentUser?.id === userId && button.isConnected) {
      const total = communityNode('communityFeed').querySelector('[data-community-likes-for]');
      if (total?.dataset.communityLikesFor === post.author_id) {
        const count = Math.max(0, Number(total.dataset.count) + delta);
        total.dataset.count = String(count);
        total.textContent = count.toLocaleString();
      }
    }
  } catch {
    showLike(wasLiked, previousCount);
    if (currentUser?.id === userId && button.isConnected) communityStatus('Couldn’t save your like. Try again.');
  } finally {
    button.disabled = false;
  }
}

async function updateBullionFollow(post, selected, button) {
  if (!communitySignIn('follow collectors') || button.disabled) return;
  const userId = currentUser.id;
  const keys = {follower_id:userId, followed_id:post.author_id};
  const controls = () => document.querySelectorAll('[data-follow-author="' + post.author_id + '"]');
  function paint(active, busy) {
    for (const control of controls()) {
      control.textContent = active ? (control.dataset.activeLabel || 'Following') : (control.dataset.inactiveLabel || 'Follow');
      control.setAttribute('aria-pressed', active);
      control.disabled = busy;
    }
  }
  paint(!selected, true);
  try {
    const target = supabaseClient.from('community_follows');
    await communityData(selected ? target.delete().match(keys) : target.insert(keys));
    if (currentUser?.id !== userId) return;
    paint(!selected, false);
    const ownCount = document.querySelector('[data-following-for="' + userId + '"]');
    if (ownCount) {
      const next = Math.max(0, Number(ownCount.textContent.replace(/[^0-9]/g,'')) + (selected ? -1 : 1));
      ownCount.textContent = next.toLocaleString();
      ownCount.setAttribute('aria-label', 'Following, ' + next);
    }
    const count = document.querySelector('[data-followers-for="' + post.author_id + '"]');
    if (count) {
      const next = Math.max(0, Number(count.textContent.replace(/[^0-9]/g,'')) + (selected ? -1 : 1));
      count.textContent = next.toLocaleString();
      count.setAttribute('aria-label', 'Followers, ' + next);
    }
  } catch {
    if (currentUser?.id !== userId) return;
    paint(selected, false);
    const status = button.closest('dialog')?.querySelector('[role=status]');
    if (status) status.textContent = 'Couldn’t save that change. Try again.';
    else communityStatus('Couldn’t save that change. Try again.');
  }
}

function communitySeenKey(id) {
  return 'benza.community.activity.seen.' + id;
}

async function refreshCommunityBadge(bell) {
  const id = bell?.dataset.activityOwner;
  if (!id || currentUser?.id !== id) return;
  const key = communitySeenKey(id);
  try {
    const seen = localStorage.getItem(key);
    let query = supabaseClient.rpc('community_activity_feed', {}, {head:true,count:'exact'});
    if (seen) query = query.gt('occurred_at', seen);
    const {count} = await communityData(query);
    if (currentUser?.id !== id || localStorage.getItem(key) !== seen) return;
    bell.lastChild.textContent = count > 99 ? '99+' : String(count || 0);
    bell.lastChild.hidden = !count;
    bell.setAttribute('aria-label', count ? 'Community activity, ' + count + ' unread' : 'Community activity');
  } catch { /* Keep the last successful count during a connection interruption. */ }
}

function refreshVisibleCommunityBadge() {
  const bell = document.querySelector('.communityBell');
  if (bell && !document.hidden && bell.getClientRects().length) void refreshCommunityBadge(bell);
}
setInterval(refreshVisibleCommunityBadge, 30000);
document.addEventListener('visibilitychange', refreshVisibleCommunityBadge);

function openCommunityList(title, profileId = currentUser?.id, blockedIds = []) {
  const userId = currentUser?.id;
  if (!profileId) return;
  const activity = title === 'Activity';
  const followers = title === 'Followers';
  const dialog = communityElement('dialog', 'communityListDialog');
  const list = communityElement('div', 'communityPeopleList');
  const status = communityElement('p', 'communityStatus');
  status.setAttribute('role', 'status');
  const more = communityButton('Load more', load, 'communitySecondary');
  const close = communityButton('×', () => dialog.close(), 'communityListClose');
  close.setAttribute('aria-label', 'Close ' + title);
  const head = communityElement('header', 'communityProfileHead');
  head.append(communityElement('h3', '', title));
  head.append(close);
  dialog.setAttribute('aria-label', title);
  const scroll = communityElement('div', 'communityListScroll');
  scroll.append(list, status, more);
  dialog.append(head, scroll);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  let offset = 0;
  let after = null;
  async function load() {
    more.disabled = true;
    status.textContent = 'Loading…';
    const key = followers ? 'follower_id' : 'followed_id';
    try {
      let query = activity ? supabaseClient.rpc('community_activity_feed')
        .order('occurred_at', {ascending:false}).order('actor').order('kind').order('post_id')
        : filterCommunityBlockedCollectors(supabaseClient.from('community_follows').select(key)
          .eq(followers ? 'followed_id' : 'follower_id', profileId), key, blockedIds).order(key);
      if (!activity && after) query = query.gt(key, after);
      const {data} = await communityData(activity ? query.range(offset, offset + 30) : query.limit(31));
      const page = data.slice(0,30);
      const ids = page.map(row => row.actor || row[key]).filter(Boolean);
      const uniqueIds = [...new Set(ids)];
      const [profiles, relations, incoming] = ids.length ? await Promise.all([
        communityData(supabaseClient.from('community_profiles').select('id,display_name,avatar_style,avatar_initials').in('id',uniqueIds)),
        !userId ? {data:[]} : communityData(supabaseClient.from('community_follows').select('followed_id').eq('follower_id',userId).in('followed_id',uniqueIds)),
        !userId ? {data:[]} : communityData(supabaseClient.from('community_follows').select('follower_id').eq('followed_id',userId).in('follower_id',uniqueIds))
      ]) : [{data:[]},{data:[]},{data:[]}];
      const followed = new Set(relations.data.map(row => row.followed_id));
      const followsMe = new Set(incoming.data.map(row => row.follower_id));
      if (!dialog.open || currentUser?.id !== userId) return;
      const names = new Map(profiles.data.map(profile => [profile.id, profile]));
      for (const row of page) {
        const profile = names.get(row.actor || row[key]);
        const name = profile?.display_name || 'Collector';
        const entry = communityElement('div', 'communityListEntry');
        const labels = {reply:' replied to your comment',comment:' commented on your post',mention:' mentioned you',follow:' followed you',like:' liked your post'};
        const decision = row.kind === 'approved' || row.kind === 'declined';
        const label = decision ? 'Your post was ' + row.kind : activity ? name + labels[row.kind] : name;
        const body = communityElement('div');
        body.append(communityButton(label, () => {
          dialog.close();
          if (decision) void showBullionGallery('mine');
          else if (row.post_id) void openCommunityConversation(row.post_id,row.comment_id);
          else if (profile) void showBullionGallery('profile', profile.id);
        }, 'communityAuthor'));
        if (activity) {
          if (row.caption) body.append(communityElement('p','',row.caption));
          body.append(communityElement('small','',new Date(row.occurred_at).toLocaleString(undefined,
            {month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})));
        }
        entry.append(communityAvatar(profile), body);
        if (userId && profile && profile.id !== userId) {
          const inactive = followsMe.has(profile.id) ? 'Follow back' : 'Follow';
          const active = followed.has(profile.id);
          const follow = communityButton(active ? 'Following' : inactive, () =>
            updateBullionFollow({author_id:profile.id}, follow.getAttribute('aria-pressed') === 'true', follow), 'communityRowFollow');
          follow.dataset.followAuthor = profile.id;
          follow.dataset.inactiveLabel = inactive;
          follow.setAttribute('aria-pressed', active);
          entry.append(follow);
        }
        list.append(entry);
      }
      if (activity && !offset && page.length) {
        const key = communitySeenKey(userId);
        const latest = page[0].occurred_at;
        if (!localStorage.getItem(key) || latest > localStorage.getItem(key)) localStorage.setItem(key, latest);
        refreshVisibleCommunityBadge();
      }
      if (!activity && page.length) after = page[page.length - 1][key];
      offset += page.length;
      more.textContent = 'Load more';
      status.textContent = offset ? '' : ({Activity:'New follows, likes and mentions will appear here.', Followers:'No followers yet.', Following:'No collectors followed yet.'})[title];
      more.hidden = data.length <= 30;
    } catch {
      status.textContent = 'Couldn’t load this list.';
      more.textContent = 'Try again';
    } finally {
      more.disabled = false;
    }
  }
  void load();
}

function communityFormField(label, input) {
  const wrapper = communityElement('label', '', label);
  wrapper.append(input);
  return wrapper;
}

function communitySelect(values, labelForValue = value => value) {
  const select = communityElement('select');
  for (const value of values) {
    const option = communityElement('option', '', labelForValue(value));
    option.value = value;
    select.append(option);
  }
  return select;
}

function openCommunityDialog(title, fields, action, submit) {
  const dialog = communityNode('communityDialog');
  const form = communityNode('communityForm');
  const status = communityNode('communityFormStatus');
  const button = communityNode('communityDialogSubmit');
  const cancel = communityNode('communityDialogCancel');
  const userId = currentUser?.id;
  communityNode('communityDialogTitle').textContent = title;
  communityNode('communityFormFields').replaceChildren(...fields);
  status.textContent = '';
  button.textContent = action;
  cancel.onclick = () => dialog.close();
  dialog.oncancel = event => { if (button.disabled) event.preventDefault(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (button.disabled || currentUser?.id !== userId) return;
    button.disabled = cancel.disabled = true;
    status.textContent = '';
    try {
      const message = await submit();
      dialog.close();
      if (currentUser?.id === userId) {
        await loadBullionGallery();
        if (message) communityStatus(message);
      }
    } catch (error) {
      const nameTaken = error.code === '23505' && error.message?.includes('community_profiles_display_name_unique');
      status.textContent = nameTaken ? 'That display name is already taken. Choose another name.'
        : error.message?.includes('community_profile_content_allowed')
          ? 'Edit your display name or bio to remove abusive or explicit language.'
          : error.message === 'Wait for the photo preview before saving.' || error.message === 'Choose a different image. This photo could not be opened.'
            ? error.message : 'Couldn’t complete that action. Please try again.';
    } finally {
      button.disabled = cancel.disabled = false;
    }
  };
  dialog.showModal();
}

function openCommunityPhoto(photo) {
  const dialog = communityElement('dialog', 'communityPhotoDialog');
  dialog.setAttribute('aria-label', 'Community photo viewer');
  const controls = communityElement('div', 'communityPhotoControls');
  const viewport = communityElement('div', 'communityPhotoViewport');
  const frame = communityElement('div', 'communityPhotoFrame');
  const image = photo.cloneNode();
  image.classList.add('communityPhoto');
  image.loading = 'eager';
  const groupPhoto = !!photo.closest('.communityGroupPhoto,.communityGroupReviewPhotoButton');
  if (groupPhoto) dialog.classList.add('communityGroupPhotoDialog');
  let zoom = 1;
  let pinch;
  const zoomOut = communityButton('−', () => setZoom(zoom / 1.5));
  const zoomIn = communityButton('+', () => setZoom(zoom * 1.5));
  zoomOut.setAttribute('aria-label', 'Zoom out');
  zoomIn.setAttribute('aria-label', 'Zoom in');
  const close = communityButton('Close', () => dialog.close());
  close.autofocus = true;

  function setZoom(value, x = viewport.clientWidth / 2, y = viewport.clientHeight / 2) {
    const previous = zoom;
    zoom = Math.max(1, Math.min(4, value));
    const left = (viewport.scrollLeft + x) * zoom / previous - x;
    const top = (viewport.scrollTop + y) * zoom / previous - y;
    frame.style.width = frame.style.height = (zoom * 100) + '%';
    viewport.scrollLeft = left;
    viewport.scrollTop = top;
    zoomOut.disabled = zoom === 1;
    zoomIn.disabled = zoom === 4;
  }

  function pinchDistance(touches) {
    return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  }

  viewport.addEventListener('touchstart', event => {
    if (event.touches.length === 2) pinch = {distance:pinchDistance(event.touches), zoom};
  });
  viewport.addEventListener('touchmove', event => {
    if (event.touches.length !== 2 || !pinch?.distance) return;
    event.preventDefault();
    const [first, second] = event.touches;
    const bounds = viewport.getBoundingClientRect();
    setZoom(pinch.zoom * pinchDistance(event.touches) / pinch.distance,
      (first.clientX + second.clientX) / 2 - bounds.left, (first.clientY + second.clientY) / 2 - bounds.top);
  }, {passive:false});
  viewport.addEventListener('touchend', () => { pinch = null; });
  viewport.addEventListener('touchcancel', () => { pinch = null; });

  frame.append(image);
  viewport.append(frame);
  controls.append(zoomOut, zoomIn, close);
  dialog.append(controls, viewport);
  if (groupPhoto) {
    dialog.addEventListener('gesturestart', event => event.preventDefault(), {passive:false});
    dialog.addEventListener('gesturechange', event => event.preventDefault(), {passive:false});
    dialog.addEventListener('gestureend', event => event.preventDefault(), {passive:false});
  }
  dialog.addEventListener('close', () => dialog.remove(), {once:true});
  document.body.append(dialog);
  dialog.showModal();
  setZoom(1);
}

async function prepareBullionPhoto(file, maxDimension = 1600) {
  if (!file || file.size > 25 * 1024 * 1024) throw new Error('Choose a photo under 25 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Choose a different image. This photo could not be opened.'));
      image.src = url;
    });
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', {alpha:false});
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (!blob) throw new Error('Couldn’t prepare this photo.');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function composeBullionPost() {
  if (!communitySignIn('post in Community')) return;
  const userId = currentUser.id;
  const hasProfile = bullionCommunity.account === userId && !!bullionCommunity.profile;
  const name = communityElement('input');
  name.maxLength = 32;
  name.minLength = 2;
  name.required = !hasProfile;
  const photo = communityElement('input');
  photo.type = 'file'; photo.accept = 'image/*'; photo.required = false;
  const metal = communitySelect(communityMetals);
  const type = communitySelect(communityPhotoTypes, communityItemTypeLabel);
  const caption = communityElement('textarea');
  caption.placeholder = 'What would you like to share about bullion?';
  caption.maxLength = 280; caption.minLength = 3; caption.required = true;
  const fields = hasProfile ? [] : [communityFormField('Public display name', name)];
  const picker = communityElement('label', 'communityPhotoPicker');
  const pickerTitle = communityElement('strong', '', 'Add a photo (optional)');
  const pickerDetail = communityElement('span', '', 'Up to 25 MB');
  photo.setAttribute('aria-label', 'Add a photo (optional)');
  photo.onchange = () => {
    const file = photo.files[0];
    details.hidden = !file;
    pickerTitle.textContent = file ? 'Change photo' : 'Add a photo (optional)';
    pickerDetail.textContent = file ? file.name : 'Up to 25 MB';
    photo.setCustomValidity(file && file.size > 25 * 1024 * 1024 ? 'Choose a photo under 25 MB.' : '');
  };
  picker.append(photo, pickerTitle, pickerDetail);
  const details = communityElement('div', 'communityPieceDetails');
  details.hidden = true;
  details.append(communityFormField('Metal', metal), communityFormField('Item type', type));
  fields.push(picker, details, communityFormField('Your post', caption),
    communityElement('p', 'communitySubmissionNote', 'Our community is for bullion collectors. We review each post before it appears in the feed to keep posts focused on bullion. Leave out sales offers, personal details, and storage locations.'));
  openCommunityDialog('Post', fields, 'Submit for review', async () => {
    const image = photo.files[0] ? await prepareBullionPhoto(photo.files[0]) : null;
    if (currentUser?.id !== userId) throw new Error('Account changed.');
    if (!hasProfile) {
      const own = await communityData(supabaseClient.from('community_profiles').select('id').eq('id', userId).maybeSingle());
      if (!own.data) await communityData(supabaseClient.from('community_profiles').insert({id:userId, display_name:name.value.trim()}));
    }
    if (currentUser?.id !== userId) throw new Error('Account changed.');
    const id = crypto.randomUUID();
    await communityData(supabaseClient.from('community_posts').insert({
      id, author_id:userId, metal:image ? metal.value.toLowerCase() : 'bullion', item_type:image ? type.value : 'Discussion', caption:caption.value.trim()
    }));
    try {
      if (currentUser?.id !== userId) throw new Error('Account changed.');
      if (image) await communityData(supabaseClient.storage.from('bullion-community').upload(userId + '/' + id + '.jpg', image));
    } catch (error) {
      if (currentUser?.id === userId) await supabaseClient.from('community_posts').delete().eq('id', id);
      throw error;
    }
    return 'Post submitted. It will appear in the feed once approved.';
  });
}

async function avatarRevision(id) {
  return (await communityData(supabaseClient.rpc('benza_avatar_revision', {target:id}))).data;
}

async function addAvatarReport(card, avatar, target, viewer) {
  if (!await communityAvatarPhotosAvailable() || currentUser?.id !== viewer) return;
  try {
    const rev = await avatarRevision(target);
    if (!rev || currentUser?.id !== viewer) return;
    communityAvatarPhotoUrls.delete(viewer + ':' + target);
    const url = await communityAvatarPhotoUrl(viewer, target);
    if (!url) return;
    const image = communityElement('img');
    image.alt = '';
    image.src = url;
    await image.decode();
    if (rev !== await avatarRevision(target) || currentUser?.id !== viewer) return;
    avatar.replaceChildren(image);
    card.append(communityButton('Report profile photo', () => {
      const reason = communitySelect(['Inappropriate content','Privacy concern','Impersonation','Spam']);
      openCommunityDialog('Report profile photo', [communityFormField('Reason', reason)], 'Send report', async () => {
        if (currentUser?.id !== viewer) throw new Error('Account changed.');
        await communityData(supabaseClient.rpc('benza_report_avatar', {target,rev,category:reason.value}));
        return 'Photo reported for review.';
      });
    }, 'communityProfileAction'));
  } catch {
    // Older backends lack the review RPC. Preserve initials and the block action.
  }
}

async function avatarReviewCards(viewer) {
  if (!await communityAvatarPhotosAvailable()) return [];
  try {
    const {data} = await communityData(supabaseClient.rpc('benza_avatar_queue'));
    return data.map(({subject_id:target, revision:rev, reason, display_name:name}) => {
      const card = communityElement('section', 'communityProfile');
      card.append(communityElement('strong', '', 'Profile photo · ' + name), communityElement('p','',reason));
      const image = communityElement('img');
      image.alt = 'Reported profile photo';
      image.width = image.height = 160;
      const actions = communityElement('div','communityProfileHead');
      for (const hide_photo of [true,false]) {
        const label = hide_photo ? 'Hide photo' : 'Dismiss report';
        actions.append(communityButton(label, () => {
          openCommunityDialog(label + '?', [], label, async () => {
            if (currentUser?.id !== viewer) throw new Error('Account changed.');
            await communityData(supabaseClient.rpc('benza_resolve_avatar',{target,rev,hide_photo}));
            communityAvatarPhotoUrls.clear();
            return hide_photo ? 'Photo hidden from other collectors.' : 'Report dismissed.';
          });
        }));
      }
      communityAvatarPhotoUrls.delete(viewer + ':' + target);
      void communityAvatarPhotoUrl(viewer,target).then(async url => {
        if (!url) throw new Error();
        image.src = url;
        await image.decode();
        if (currentUser?.id !== viewer || rev !== await avatarRevision(target)) throw new Error();
        card.append(image,actions);
      }).catch(() => card.append(communityElement('p','','Photo unavailable. Refresh before reviewing.')));
      return card;
    });
  } catch {
    return [communityElement('p','','Photo review unavailable. Refresh to retry.')];
  }
}

function reportBullionPost(post) {
  if (!communitySignIn('report a bullion post')) return;
  const reason = communitySelect(['Off topic','Privacy concern','Spam or promotion','Inappropriate content']);
  openCommunityDialog('Report this post', [communityFormField('Reason', reason)], 'Send report', async () => {
    const result = await supabaseClient.from('community_reports')
      .insert({post_id:post.id, reporter_id:currentUser.id, reason:reason.value});
    if (result.error?.code === '23505') return 'You already have an open report for this post.';
    if (result.error) throw result.error;
    return 'Report sent for review.';
  });
}

function blockBullionCollector(authorId, afterBlock = null) {
  if (!communitySignIn('block a collector')) return;
  openCommunityDialog('Block this collector?',
    [communityElement('p', '', 'Their posts, comments and group messages will be hidden and any follows between you will be removed.')], 'Block collector', async () => {
      const result = await supabaseClient.from('community_blocks').insert({blocker_id:currentUser.id, blocked_id:authorId});
      if (result.error && result.error.code !== '23505') throw result.error;
      if (afterBlock) await afterBlock();
      return 'Collector blocked.';
    });
}

function unblockBullionCollector(collector) {
  const userId = currentUser?.id;
  if (!userId) return;
  openCommunityDialog('Unblock ' + collector.display_name + '?',
    [communityElement('p', '', 'You can see each other’s Community content again. Previous follows won’t be restored.')],
    'Unblock', async () => {
      await communityData(supabaseClient.from('community_blocks')
        .delete().match({blocker_id:userId, blocked_id:collector.blocked_id}));
      return 'Collector unblocked.';
    });
}

function deleteBullionPost(post) {
  openCommunityDialog('Delete your post?', [], 'Delete post', async () => {
    await communityData(supabaseClient.from('community_posts').delete().eq('id', post.id));
    if (post.item_type === 'Discussion') return 'Post deleted.';
    const {error} = await supabaseClient.storage.from('bullion-community').remove([post.photo_path, post.public_photo_path]);
    if (error) console.warn('Community photo cleanup failed:', error);
    return 'Post deleted.';
  });
}

function moderateBullionPost(post, status) {
  const title = {approved:'Approve this post?', declined:'Decline this post?', removed:'Remove this post?'}[status];
  const moderatorId = currentUser?.id;
  const reason = status === 'declined'
    ? communitySelect(['Off topic','Privacy concern','Spam or promotion','Inappropriate content','Photo quality']) : null;
  openCommunityDialog(title, reason ? [communityFormField('Reason', reason)] : [], title.split(' ')[0], async () => {
    if (status === 'approved' && post.item_type !== 'Discussion') {
      // Publish a new JPEG rendered from pixels. The submitted file stays private.
      const bucket = supabaseClient.storage.from('bullion-community');
      const {data: original} = await communityData(bucket.download(post.photo_path));
      const image = await prepareBullionPhoto(original);
      if (currentUser?.id !== moderatorId) throw new Error('Account changed.');
      const {error} = await bucket.upload(post.public_photo_path, image);
      if (error && String(error.statusCode) !== '409') throw error;
    }
    if (currentUser?.id !== moderatorId) throw new Error('Account changed.');
    const changes = {status, review_reason:reason?.value || null};
    if (status === 'approved') changes.published_at = new Date().toISOString();
    await communityData(supabaseClient.from('community_posts').update(changes).eq('id', post.id).eq('status', post.status).select('id').single());
    return status === 'approved' ? 'Post published.' : 'Review saved.';
  });
}

async function resolveBullionReports(postId) {
  try {
    await communityData(supabaseClient.from('community_reports').update({resolved_at:new Date().toISOString()})
      .eq('post_id', postId).is('resolved_at', null));
    await loadBullionGallery();
  } catch {
    communityStatus('Couldn’t resolve those reports. Try again.');
  }
}

async function showCollectorGroups(filter = 'My groups', inviteView='received') {
  const panel = communityNode('groupsBody');
  const tabs = communityElement('div', 'communityFilters communityGroupTabs');
  const list = communityElement('div', 'communityFeed');
  const intro=communityElement('div','communityGroupsIntro');
  const disclaimer=communityElement('p','','Connect with fellow bullion collectors. Keep discussions respectful, bullion-related and free of financial solicitation.');
  const resources=communityNode('communityPanel').querySelector('.communityResources')?.cloneNode(true) || communityElement('div','communityResources');
  const support=resources.querySelector('a[href="support.html"],a[href^="support.html?"]');
  if(support)support.href='support.html?from=groups';
  intro.append(disclaimer,resources);
  const toolbar=communityElement('div','communityToolbar communityGroupsToolbar');
  const review=communityButton('Review queue',()=>openBullionNewsSection('review'),'communitySecondary');
  review.hidden=true;
  toolbar.append(communityButton('Create group',createCollectorGroup,'communityPrimary communityEditPill'),review);
  panel.replaceChildren(intro,toolbar,tabs,list);
  const account=currentUser?.id;
  if(account)void (async()=>{
    try{
      const {data}=await communityData(supabaseClient.from('community_moderators').select('user_id').eq('user_id',account).maybeSingle());
      if(review.isConnected && currentUser?.id===account)review.hidden=!data;
    }catch{/* Fail closed: never expose the review shortcut without verified moderator membership. */}
  })();
  for (const [option,label] of [['My groups','Joined'],['Manage','Manage'],['Discover','Discover'],['Invitations','Invites']]) {
    const button = communityButton(label, () => showCollectorGroups(option));
    button.setAttribute('aria-pressed', option === filter);
    tabs.append(button);
  }
  const viewer = currentUser?.id;
  if (!viewer) {
    list.append(communityButton('Sign in to use Groups', () => communitySignIn('use Groups')));
    return;
  }
  if(filter==='Invitations'){
    const subnav=communityElement('div','communityInviteTabs');
    for(const [value,label] of [['received','Received'],['sent','Sent']]){
      const button=communityButton(label,()=>showCollectorGroups('Invitations',value));
      button.setAttribute('aria-pressed',String(inviteView===value));subnav.append(button);
    }
    panel.insertBefore(subnav,list);
    const createInvite=communityButton('＋ Create invite',()=>chooseCollectorInviteGroup(),'communityPrimary communityCreateInvite');
    panel.insertBefore(createInvite,subnav);
    if(inviteView==='sent'){
      try{
        const {data}=await communityData(supabaseClient.rpc('collector_group_sent_invites'));
        if(!list.isConnected || currentUser?.id!==viewer)return;
        subnav.lastElementChild.textContent='Sent ('+data.length+')';
        if(!data.length)list.textContent='No pending outgoing invitations.';
        for(const invite of data){
          const card=communityElement('article','communityPost communityGroupCard');
          const body=communityElement('div','communityPostBody');
          body.append(communityElement('strong','',invite.group_name));
          const identity=communityElement('div','communityGroupIdentity');
          identity.append(communityAvatar(invite),communityElement('strong','',invite.display_name),communityElement('span','communityPostCategory','Pending'));
          body.append(identity,communityElement('small','','Sent '+new Date(invite.sent_at).toLocaleString()));
          const cancel=communityButton('Cancel invitation',async()=>{
            if(!window.confirm('Cancel invitation to '+invite.display_name+'?'))return;
            cancel.disabled=true;
            try{
              await communityData(supabaseClient.rpc('collector_group_cancel_invite',{gid:invite.group_id,target:invite.profile_id}));
              if(list.isConnected && currentUser?.id===viewer)await showCollectorGroups('Invitations','sent');
            }catch{window.alert('Couldn’t cancel invitation. Please refresh.');}
            finally{cancel.disabled=false;}
          });
          body.append(cancel);card.append(body);list.append(card);
        }
      }catch{if(list.isConnected)list.textContent='Couldn’t load sent invitations. Try again.';}
      return;
    }
  }
  try {
    const {data: memberships} = await communityData(supabaseClient.from('collector_group_members')
      .select('group_id,role').eq('profile_id',viewer));
    const roles = new Map(memberships.map(m => [m.group_id,m.role]));
    let query = supabaseClient.from('collector_groups').select('id,name,bio,topic,creator_id,finish,initials,is_private');
    if (filter === 'Invitations') {
      const {data: invites} = await communityData(supabaseClient.from('collector_group_invites').select('group_id').eq('profile_id',viewer).eq('status','pending'));
      if (!invites.length) { list.textContent = 'No pending invitations.'; return; }
      query = query.in('id',invites.map(i => i.group_id));
    } else if (filter === 'Discover') query = query.eq('is_private',false);
    else {
      const ids = [...roles.keys()].filter(id => filter !== 'Manage' || roles.get(id) !== 'member');
      if (!ids.length) { list.textContent = 'No groups here yet.'; return; }
      query = query.in('id',ids);
    }
    const {data} = await communityData(query.order('name'));
    const {data: activity} = await communityData(supabaseClient.rpc('collector_group_activity'));
    const byGroup = new Map(activity.map(item => [item.group_id,item]));
    if (filter !== 'Discover' && filter !== 'Invitations') data.sort((a,b) =>
      (byGroup.get(b.id)?.latest || '').localeCompare(byGroup.get(a.id)?.latest || ''));
    if (currentUser?.id !== viewer || !list.isConnected) return;
    const controls = communityElement('div','communityFilters');
    const search = communityElement('input');
    search.type = 'search';
    search.placeholder = 'Search groups';
    search.setAttribute('aria-label','Search groups');
    const topic = communityElement('select');
    topic.setAttribute('aria-label','Filter groups by subject');
    const subjects = new Map();
    for (const group of data) {
      const label = (group.topic || '').trim();
      if (label && !subjects.has(label.toLowerCase())) subjects.set(label.toLowerCase(),label);
    }
    const all = communityElement('option','','All subjects');
    all.value = ''; topic.append(all);
    for (const [value,label] of [...subjects].sort((a,b) => a[1].localeCompare(b[1]))) {
      const option = communityElement('option','',label);
      option.value = value; topic.append(option);
    }
    controls.append(search,topic);
    panel.insertBefore(controls,list);
    const render = () => {
      if (!list.isConnected || currentUser?.id !== viewer) return;
      list.replaceChildren();
      const needle = search.value.trim().toLowerCase();
      const matches = data.filter(group =>
        (!topic.value || (group.topic || '').trim().toLowerCase() === topic.value) &&
        (!needle || [group.name,group.bio,group.topic].some(value => (value || '').toLowerCase().includes(needle))));
      for (const group of matches) {
        const card=communityElement('article','communityPost communityGroupCard communityGroupListing');
        card.dataset.finish=group.finish||'classic';
        const body=communityElement('div','communityPostBody');
        const identity=communityElement('div','communityGroupIdentity');
        const titleBlock=communityElement('div','communityGroupListingTitle');
        const title=communityElement('h3','',group.name);
        const meta=communityElement('div','communityGroupMeta');
        const privacy=group.is_private?'Private':'Public';
        const subject=(group.topic||'').trim();
        const privacyLabel=communityElement('span','communityGroupListingPrivacy');
        const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
        icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
        const path=document.createElementNS('http://www.w3.org/2000/svg','path');
        path.setAttribute('d',group.is_private?'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c-5 5-5 13 0 18m0-18c5 5 5 13 0 18');
        path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.7');path.setAttribute('stroke-linejoin','round');icon.append(path);
        privacyLabel.append(icon,document.createTextNode(privacy+(subject&&subject.toLowerCase()!==privacy.toLowerCase()?' · '+subject:'')));
        meta.append(privacyLabel);
        titleBlock.append(title,meta);
        identity.append(communityAvatar({display_name:group.name,avatar_style:group.finish,avatar_initials:group.initials}),titleBlock);
        const actions=communityElement('div','communityGroupActions');
        body.append(identity);
        if (group.bio) body.append(communityElement('p','',group.bio));
        if (roles.has(group.id)) {
          const role = roles.get(group.id);
          const roleLabel=communityElement('span','communityGroupMemberRole',role[0].toUpperCase()+role.slice(1));roleLabel.dataset.role=role;identity.append(roleLabel);
          const activity = byGroup.get(group.id);
          if (activity?.unread) meta.append(communityElement('span','communityPostCategory',activity.unread+' unread'));
          if (activity?.muted) meta.append(communityElement('span','communityPostCategory','Muted'));
          const info=communityButton('ⓘ',()=>showCollectorGroupInfo(group),'communityGroupListingInfo');
          info.setAttribute('aria-label','Group info: '+group.name);
          actions.append(communityButton('Open chat',()=>showCollectorChat(group),'communityPrimary'),info);
        } else {
          const join = groupActionButton(group,filter === 'Invitations' ? 'Accept invitation' : 'Join group','join',null,() => showCollectorChat(group));
          join.classList.add('communityPrimary');
          actions.append(join);
          if (filter === 'Invitations') actions.append(groupActionButton(group,'Decline','decline',null,() => showCollectorGroups(filter)));
        }
        body.append(actions);
        card.append(body);
        list.append(card);
      }
      if (!matches.length) list.textContent = data.length ? 'No groups match your search.' : 'No groups here yet.';
    };
    search.addEventListener('input',render);
    topic.addEventListener('change',render);
    render();
  } catch { list.textContent = 'Couldn’t load groups. Try again.'; }
}

async function showCollectorGroupInfo(group) {
  const panel = communityNode('groupsBody');
  const search = communityElement('input');
  search.type = 'search';
  search.placeholder = 'Search members';
  search.setAttribute('aria-label','Search members');
  const list=communityElement('div','communityGroupMemberList');
  const heading=communityElement('h4','','Members');
  const info=communityElement('section','communityGroupInfo');
  const back=communityButton('‹ My groups',()=>showCollectorGroups(),'communityGroupInfoBack');
  const hero=communityElement('div','communityGroupInfoHero');
  const identity=communityElement('div','communityGroupInfoIdentity');
  const title=communityElement('h3','',group.name);
  const meta=communityElement('div','communityGroupMeta');
  meta.append(communityElement('span','communityPostCategory',group.is_private?'Private':'Public'));
  if(group.topic && group.topic.toLowerCase()!==(group.is_private?'private':'public'))meta.append(communityElement('span','communityPostCategory',group.topic));
  identity.append(title,meta);
  hero.append(communityAvatar({display_name:group.name,avatar_style:group.finish,avatar_initials:group.initials}),identity);
  if(group.bio){const bio=communityElement('p','communityGroupInfoBio',group.bio);hero.append(bio);}
  const actions=communityElement('div','communityGroupInfoActions');
  const memberSection=communityElement('section','communityGroupMemberSection');
  memberSection.append(heading,search,list);
  const danger=communityElement('div','communityGroupDanger');danger.hidden=true;
  info.append(back,hero,actions,memberSection,danger);
  panel.replaceChildren(info);
  function decorate(button,kind){
    const paths={chat:'M20 11.5a8 8 0 0 1-8 8H4l1.8-4A8 8 0 1 1 20 11.5Z',bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',flag:'M5 21V4m0 1c5-4 9 4 14 0v11c-5 4-9-4-14 0',invite:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 21v-2a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v2M19 3v6m-3-3h6',edit:'m4 20 4-1 12-12-3-3L5 16l-1 4Z',trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7',leave:'M10 4H5v16h5m4-12 5 4-5 4m-5-4h10'};
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d',paths[kind]);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.7');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
    svg.append(path);const label=communityElement('span','',button.textContent);
    button.replaceChildren(svg,label);return button;
  }
  const viewer = currentUser?.id;
  try {
    const members = [];
    for (let offset = 0;; offset += 100) {
      const {data} = await communityData(supabaseClient.from('collector_group_members')
        .select('profile_id,role,community_profiles(id,display_name,avatar_style,avatar_initials)')
        .eq('group_id',group.id).order('profile_id').range(offset,offset+99));
      if (!list.isConnected || currentUser?.id !== viewer) return;
      members.push(...data.filter(m => m.community_profiles));
      if (data.length < 100) break;
    }
    const rank = {owner:0,leader:1,member:2};
    members.sort((a,b) => rank[a.role]-rank[b.role] ||
      a.community_profiles.display_name.localeCompare(b.community_profiles.display_name));
    const myRole = members.find(m => m.profile_id === viewer)?.role;
    actions.append(decorate(communityButton('Open chat',()=>showCollectorChat(group),'communityPrimary'),'chat'));
    const {data: preference} = await communityData(supabaseClient.from('collector_group_members').select('muted').eq('group_id',group.id).eq('profile_id',viewer).single());
    if (!list.isConnected || currentUser?.id !== viewer) return;
    actions.append(decorate(groupActionButton(group,preference.muted?'Unmute group':'Mute group',preference.muted?'unmute':'mute',null,()=>showCollectorGroupInfo(group)),'bell'));
    if(myRole==='owner'||myRole==='leader')actions.append(decorate(communityButton('Invite collector',()=>inviteCollector(group)),'invite'));
    if(myRole==='owner')actions.append(decorate(communityButton('Edit group',()=>editCollectorGroup(group)),'edit'));
    if(myRole){
      danger.hidden=false;
      danger.append(decorate(communityButton('Report group',()=>reportCollectorGroup(group)),'flag'));
      if(myRole==='owner'){
        danger.append(decorate(groupActionButton(group,'Delete group','delete',null,()=>showCollectorGroups()),'trash'));
        danger.append(communityElement('small','','Deleting a group permanently removes its messages and memberships for everyone.'));
      }else danger.append(decorate(groupActionButton(group,'Leave group','leave',null,()=>showCollectorGroups()),'leave'));
    }
    heading.textContent = 'Members (' + members.length + ')';
    search.oninput = () => {
      list.replaceChildren();
      for (const member of members) {
        const profile = member.community_profiles;
        if (!profile.display_name.toLowerCase().includes(search.value.trim().toLowerCase())) continue;
        const link = communityButton('', () => {
          openBullionNewsSection('community');
          void showBullionGallery(profile.id === currentUser?.id ? 'mine' : 'profile',profile.id);
        }, 'communityAuthor communityGroupMemberLink');
        const name=communityElement('strong','',profile.display_name);
        const role=communityElement('span','communityGroupMemberRole',member.role[0].toUpperCase()+member.role.slice(1));
        role.dataset.role=member.role;
        link.append(communityAvatar(profile),name,role);
        const row=communityElement('div','communityGroupMemberRow');
        row.append(link);
        if (profile.id !== viewer && (myRole === 'owner' || (myRole === 'leader' && member.role === 'member'))) {
          const menu = communityOptions('Manage ' + profile.display_name);
          const options = [['Remove member','remove'],['Ban member','ban']];
          if (myRole === 'owner') options.unshift(member.role === 'leader' ? ['Remove leadership','demote'] : ['Make leader','promote'],['Transfer ownership','transfer']);
          for (const [label,action] of options) menu.append(groupActionButton(group,label,action,profile.id,() => showCollectorGroupInfo(group)));
          row.append(menu);
        }
        list.append(row);
      }
    };
    search.oninput();
  } catch { list.textContent = 'Couldn’t load members. Try again.'; }
}

function groupActionButton(group,label,action,target,done) {
  const button = communityButton(label, async () => {
    if(action==='delete'){
      if(!window.confirm('Permanently delete '+group.name+'? All messages and memberships will be removed for everyone. This cannot be undone.'))return;
    }else if (['ban','remove','transfer','leave'].includes(action) && !window.confirm(label + ' in ' + group.name + '?')) return;
    button.disabled = true;
    try {
      await communityData(supabaseClient.rpc('collector_group_action',{gid:group.id,action,target}));
      if (button.isConnected) await done();
    } catch { window.alert('Couldn’t complete that group action.'); }
    finally { button.disabled = false; }
  });
  return button;
}

async function createCollectorGroup() {
  if (!communitySignIn('create a group')) return;
  const viewer = currentUser.id;
  try {
    const {data:profile} = await communityData(supabaseClient.from('community_profiles').select('id').eq('id',viewer).maybeSingle());
    if (currentUser?.id !== viewer) return;
    if (!profile) { openBullionNewsSection('community'); editBullionProfile(viewer,null); return; }
  } catch { window.alert('Couldn’t load your Community profile.'); return; }
  const name = communityElement('input'), bio = communityElement('textarea'), topic = communityElement('input'), initials = communityElement('input');
  name.required = true;
  name.maxLength = 64; bio.maxLength = 160; topic.maxLength = 40; initials.maxLength = 3;
  const privacy = communitySelect(['Private · invite only','Public · anyone can join']);
  const finish = communitySelect(['classic',...communityAvatarMetals],v => v[0].toUpperCase()+v.slice(1));
  const fields = [['Group name',name],['Privacy',privacy],['Bio (optional)',bio],['Topic (optional)',topic],['Avatar finish',finish],['Initials (optional)',initials]];
  openCommunityDialog('Create group',fields.map(([label,input]) => communityFormField(label,input)),'Create group',async () => {
    await communityData(supabaseClient.rpc('collector_group_create',{group_name:name.value,group_bio:bio.value,group_topic:topic.value,private_group:privacy.selectedIndex===0,avatar_finish:finish.value,avatar_initials:initials.value}));
    await showCollectorGroups('Manage');
  });
}

async function editCollectorGroup(group) {
  const viewer = currentUser?.id;
  if (!viewer) return;
  try {
    const {data: latest} = await communityData(supabaseClient.from('collector_groups')
      .select('id,name,bio,topic,is_private,finish,initials,creator_id').eq('id',group.id).single());
    if (currentUser?.id !== viewer) return;
    const name = communityElement('input'), bio = communityElement('textarea'), topic = communityElement('input'), initials = communityElement('input');
    name.required = true;
    name.maxLength = 64; bio.maxLength = 160; topic.maxLength = 40; initials.maxLength = 3;
    name.value = latest.name; bio.value = latest.bio || ''; topic.value = latest.topic || ''; initials.value = latest.initials || '';
    const privacy = communitySelect(['Private · invite only','Public · anyone can join']);
    privacy.selectedIndex = latest.is_private ? 0 : 1;
    const finish = communitySelect(['classic',...communityAvatarMetals],v => v[0].toUpperCase()+v.slice(1));
    finish.value = latest.finish || 'classic';
    const fields = [['Group name',name],['Privacy',privacy],['Bio (optional)',bio],['Subject (optional)',topic],['Avatar finish',finish],['Initials (optional)',initials]];
    openCommunityDialog('Edit group',fields.map(([label,input]) => communityFormField(label,input)),'Save changes',async () => {
      if (currentUser?.id !== viewer) throw Error('Account changed');
      const privateGroup = privacy.selectedIndex === 0;
      if (latest.is_private && !privateGroup && !window.confirm('Make this group public? Anyone can discover and join it.')) throw Error('Cancelled');
      await communityData(supabaseClient.rpc('collector_group_edit',{gid:group.id,group_name:name.value,group_bio:bio.value,group_topic:topic.value,private_group:privateGroup,avatar_finish:finish.value,avatar_initials:initials.value}));
      if (currentUser?.id === viewer) await showCollectorGroupInfo({...latest,name:name.value.trim(),bio:bio.value.trim(),topic:topic.value.trim(),is_private:privateGroup,finish:finish.value,initials:initials.value.trim().toUpperCase()});
    });
  } catch { window.alert('Couldn’t load group settings.'); }
}

async function chooseCollectorInviteGroup(){
  const viewer=currentUser?.id;
  if(!viewer)return;
  try{
    const {data:memberships}=await communityData(supabaseClient.from('collector_group_members').select('group_id,role').eq('profile_id',viewer).in('role',['owner','leader']));
    if(currentUser?.id!==viewer || communityNode('groupsPanel').hidden)return;
    if(!memberships.length){window.alert('You must be a group owner or leader to invite collectors.');return;}
    const {data:groups}=await communityData(supabaseClient.from('collector_groups').select('id,name').in('id',memberships.map(m=>m.group_id)).order('name'));
    if(currentUser?.id!==viewer || communityNode('groupsPanel').hidden)return;
    if(!groups.length){window.alert('No eligible groups found.');return;}
    if(groups.length===1){inviteCollector(groups[0]);return;}
    const dialog=communityElement('dialog','communityListDialog');
    dialog.setAttribute('aria-label','Choose a group to invite to');
    const header=communityElement('header','communityProfileHead');
    header.append(communityElement('h3','','Choose a group'),communityButton('Close',()=>dialog.close()));
    const list=communityElement('div','communityListScroll');
    for(const group of groups)list.append(communityButton(group.name,()=>{dialog.close();if(currentUser?.id===viewer)inviteCollector(group);},'communityPersonResult'));
    dialog.append(header,list);dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);dialog.showModal();
  }catch{window.alert('Couldn’t load your groups. Try again.');}
}

function inviteCollector(group) {
  const name = communityElement('input');
  name.required = true; name.autocomplete='off'; name.maxLength=32;
  name.placeholder='Search collectors';
  const viewer=currentUser?.id;
  const suggestions=communityElement('div','communityInviteSuggestions');
  suggestions.setAttribute('aria-live','polite');
  let selected=null, timer, version=0;
  name.addEventListener('input',()=>{
    selected=null; clearTimeout(timer); const request=++version;
    suggestions.replaceChildren();
    const term=name.value.trim();
    if(term.length<2) return;
    timer=setTimeout(async()=>{
      try {
        const {data}=await communityData(supabaseClient.rpc('collector_group_invite_candidates',{gid:group.id,search_text:term}));
        if(request!==version || !name.isConnected || !communityNode('communityDialog').open || currentUser?.id!==viewer) return;
        for(const profile of data){
          const option=communityButton('',()=>{selected=profile;name.value=profile.display_name; ++version;suggestions.replaceChildren(communityElement('small','','Selected: '+profile.display_name));},'communityPersonResult');
          option.append(communityAvatar(profile),communityElement('strong','',profile.display_name));suggestions.append(option);
        }
        if(!data.length) suggestions.textContent='No eligible collectors found.';
      } catch {if(request===version && name.isConnected) suggestions.textContent='Couldn’t search. Try again.';}
    },250);
  });
  openCommunityDialog('Invite collector',[communityFormField('Community display name',name),suggestions],'Invite',async () => {
    if(currentUser?.id!==viewer) throw Error('Account changed');
    let target=selected?.id;
    if(!target){
      const {data}=await communityData(supabaseClient.rpc('collector_group_invite_candidates',{gid:group.id,search_text:name.value.trim()}));
      target=data.find(p=>p.display_name.toLowerCase()===name.value.trim().toLowerCase())?.id;
    }
    if(!target) throw Error('Select a collector');
    await communityData(supabaseClient.rpc('collector_group_action',{gid:group.id,action:'invite',target}));
    if(currentUser?.id===viewer) await showCollectorGroups('Invitations','sent');
  });
}

// Size the conversation to the real visible viewport, not a guessed message height.
let collectorChatLayoutCleanup=null;
function bindCollectorChatViewport(composer,thread){
  collectorChatLayoutCleanup?.();
  const screen=communityNode('newsScreen'),root=document.documentElement;
  const visual=window.visualViewport;
  let restingHeight=visual?.height||window.innerHeight;
  let raf=0;
  const active=()=>composer.isConnected && screen.classList.contains('show') && !communityNode('groupsPanel').hidden;
  const update=()=>{
    if(!active()){cleanup();return;}
    const h=visual?.height||window.innerHeight;
    const focused=composer.contains(document.activeElement) && document.activeElement?.matches('textarea,input:not([type=file])');
    const keyboard=restingHeight-h>100;
    if(!keyboard&&!focused)restingHeight=h;
    const near=thread.scrollHeight-thread.scrollTop-thread.clientHeight<80;
    root.classList.toggle('collectorChatKeyboard',keyboard);
    screen.style.setProperty('--collector-chat-height',h+'px');
    // iOS pans the visual viewport to reveal focused inputs; follow that
    // viewport instead of leaving the fixed overlay above the visible area.
    screen.style.setProperty('--collector-chat-top',(visual?.offsetTop||0)+'px');
    if(screen.scrollTop!==0)screen.scrollTop=0;
    if(near)thread.scrollTop=thread.scrollHeight;
  };
  const schedule=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(update);};
  const observer=new MutationObserver(()=>{if(!active())cleanup();else schedule();});
  const cleanup=()=>{
    cancelAnimationFrame(raf);observer.disconnect();
    visual?.removeEventListener('resize',schedule);visual?.removeEventListener('scroll',schedule);
    window.removeEventListener('resize',schedule);
    composer.removeEventListener('focusin',schedule);composer.removeEventListener('focusout',schedule);
    root.classList.remove('collectorChatKeyboard','collectorChatActive');
    screen.style.removeProperty('--collector-chat-height');screen.style.removeProperty('--collector-chat-top');
    if(collectorChatLayoutCleanup===cleanup)collectorChatLayoutCleanup=null;
  };
  collectorChatLayoutCleanup=cleanup;
  root.classList.add('collectorChatActive');
  visual?.addEventListener('resize',schedule);visual?.addEventListener('scroll',schedule);
  window.addEventListener('resize',schedule);
  composer.addEventListener('focusin',schedule);composer.addEventListener('focusout',schedule);
  observer.observe(screen,{attributes:true,attributeFilter:['class']});
  observer.observe(communityNode('groupsPanel'),{attributes:true,attributeFilter:['hidden']});
  observer.observe(communityNode('groupsBody'),{childList:true});
  update();
}

async function showCollectorChat(group, state = {}) {
  const panel = communityNode('groupsBody');
  const rows = communityElement('div','communityFeed communityChatThread'), status = communityElement('p','communityStatus');
  status.setAttribute('role','status');
  const field = communityElement('textarea');
  field.maxLength = 2000; field.placeholder = 'Message the group…'; field.setAttribute('aria-label','Group message');
  const composer = communityElement('div','communityGroupComposer');
  const {picker,selected} = attachCollectorMentionPicker(composer,field,prefix =>
    supabaseClient.rpc('collector_group_mention_candidates',{gid:group.id,prefix}));
  const viewer = currentUser?.id;
  const limit = state.limit || 100;
  let parent = state.parent || null;
  let replyPreview = state.replyPreview || '';
  let attachment = state.attachment || null;
  let preparingPhoto = false;
  field.value = state.draft || '';
  for (const [token,id] of state.mentions || []) selected.set(token,id);
  if (parent) field.placeholder = state.placeholder || 'Reply to message…';
  const snapshot = () => ({limit,draft:field.value,parent,replyPreview,attachment,placeholder:field.placeholder,mentions:[...selected]});
  const replyBar = communityElement('div','communityChatReplyBar');
  const replyLabel = communityElement('span','',replyPreview || 'Replying to message');
  const cancel = communityButton('×', () => {parent=null; replyPreview=''; replyBar.hidden=true; field.placeholder='Message the group…';});
  cancel.setAttribute('aria-label','Cancel reply');
  replyBar.append(replyLabel,cancel); replyBar.hidden = !parent;
  const fileInput = communityElement('input');
  fileInput.type='file'; fileInput.accept='image/*'; fileInput.hidden=true;
  const attach = communityButton('', () => fileInput.click(),'communityChatAttach');
  const attachIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');
  attachIcon.setAttribute('viewBox','0 0 24 24');attachIcon.setAttribute('aria-hidden','true');
  attachIcon.setAttribute('width','24');attachIcon.setAttribute('height','24');
  const attachPath=document.createElementNS('http://www.w3.org/2000/svg','path');
  attachPath.setAttribute('d','M12 5v14M5 12h14');
  attachPath.setAttribute('fill','none');attachPath.setAttribute('stroke','currentColor');attachPath.setAttribute('stroke-width','2');
  attachPath.setAttribute('stroke-linecap','round');attachIcon.append(attachPath);attach.append(attachIcon);
  attach.setAttribute('aria-label','Attach a photo');
  const preview = communityElement('div','communityChatAttachmentPreview');
  const thumb = communityElement('img'); thumb.alt='Selected photo';
  const remove = communityButton('×',()=>{attachment=null; renderAttachment();});
  remove.setAttribute('aria-label','Remove attached photo');
  preview.append(thumb,communityElement('span','','Photo ready to send'),remove);
  function renderAttachment() {
    preview.hidden=!attachment;
    if (attachment) thumb.src=attachment.preview;
    else thumb.removeAttribute('src');
  }
  fileInput.onchange=async()=>{
    const file=fileInput.files?.[0]; fileInput.value='';
    if (!file || preparingPhoto) return;
    preparingPhoto=true; attach.disabled=send.disabled=true;
    try {
      const blob=await prepareBullionPhoto(file);
      const previewData=await new Promise((resolve,reject)=>{
        const reader=new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=reject; reader.readAsDataURL(blob);
      });
      if (!composer.isConnected || currentUser?.id!==viewer) return;
      attachment={blob,preview:previewData};
      renderAttachment(); status.textContent='';
    } catch {status.textContent='Couldn’t prepare this photo. Choose an image under 25 MB.';}
    finally {preparingPhoto=false; attach.disabled=send.disabled=false;}
  };
  const send = communityButton('Send',async () => {
    if (preparingPhoto || (!field.value.trim() && !attachment) || currentUser?.id!==viewer) return;
    send.disabled=attach.disabled=remove.disabled=true; field.disabled=true;
    try {
      const targets = [...selected].filter(([token]) => field.value.includes(token)).map(([,id]) => id);
      if (attachment) {
        const mid=crypto.randomUUID();
        const path=viewer+'/'+group.id+'/'+mid+'.jpg';
        await communityData(supabaseClient.storage.from('bullion-group-photos').upload(path,attachment.blob,{contentType:'image/jpeg',upsert:false}));
        if(currentUser?.id!==viewer) throw Error('Account changed');
        await communityData(supabaseClient.rpc('collector_group_send_photo',{gid:group.id,mid,message_body:field.value,parent,targets}));
      } else {
        await communityData(supabaseClient.rpc('collector_group_send_tagged',{gid:group.id,message_body:field.value,parent,targets}));
      }
      if (field.isConnected && currentUser?.id === viewer) {
        field.value=''; selected.clear(); parent=null; replyPreview=''; replyBar.hidden=true;
        field.placeholder='Message the group…'; attachment=null;renderAttachment();
        followBottom=true; await loadThread(true);
      }
    } catch { status.textContent='Couldn’t send. Your message is still here.'; }
    finally {send.disabled=attach.disabled=remove.disabled=false;field.disabled=false;}
  },'communityPrimary');
  send.textContent='';
  send.setAttribute('aria-label','Send message');
  send.classList.add('communityChatSend');
  const sendIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');
  sendIcon.setAttribute('viewBox','0 0 24 24');sendIcon.setAttribute('aria-hidden','true');
  const sendPath=document.createElementNS('http://www.w3.org/2000/svg','path');
  sendPath.setAttribute('d','M12 19V5m-7 7 7-7 7 7');
  sendPath.setAttribute('fill','none');sendPath.setAttribute('stroke','currentColor');sendPath.setAttribute('stroke-width','2');sendPath.setAttribute('stroke-linecap','round');sendPath.setAttribute('stroke-linejoin','round');
  sendIcon.append(sendPath);send.append(sendIcon);
  renderAttachment();
  composer.append(replyBar,preview,fileInput,attach,field,picker,send);
  const header = communityElement('div','communityChatHeader');
  header.append(communityButton('‹',() => showCollectorGroups()),communityElement('h3','',group.name),communityButton('ⓘ',() => showCollectorGroupInfo(group)));
  header.firstElementChild.setAttribute('aria-label','My groups'); header.lastElementChild.setAttribute('aria-label','Group info');
  const viewport=communityElement('div','communityChatViewport');
  viewport.append(rows);
  panel.replaceChildren(header,viewport,status,composer);
  bindCollectorChatViewport(composer,viewport);
  // Follow the latest message across asynchronous image decoding and keyboard resizing.
  let followBottom=!state.keepPosition;
  let lastScrollTop=0;
  let previousHeight=0;
  let scrollFrame=0;
  const pinBottom=()=>{
    cancelAnimationFrame(scrollFrame);
    scrollFrame=requestAnimationFrame(()=>{
      if(!viewport.isConnected || !followBottom)return;
      viewport.scrollTop=viewport.scrollHeight;
      lastScrollTop=viewport.scrollTop;
      previousHeight=viewport.scrollHeight;
    });
  };
  viewport.addEventListener('scroll',()=>{
    const top=viewport.scrollTop;
    if(top<lastScrollTop-4 && viewport.scrollHeight===previousHeight &&
      viewport.scrollHeight-top-viewport.clientHeight>100)followBottom=false;
    else if(viewport.scrollHeight-top-viewport.clientHeight<60)followBottom=true;
    lastScrollTop=top;previousHeight=viewport.scrollHeight;
  },{passive:true});
  let touchY=null;
  viewport.addEventListener('touchstart',e=>{touchY=e.touches[0]?.clientY??null;},{passive:true});
  viewport.addEventListener('touchmove',e=>{
    if(touchY!==null && e.touches[0]?.clientY>touchY+8)followBottom=false;
  },{passive:true});
  viewport.addEventListener('wheel',e=>{if(e.deltaY<0)followBottom=false;},{passive:true});
  const resizeObserver=new ResizeObserver(pinBottom);
  resizeObserver.observe(rows);resizeObserver.observe(viewport);
  const lifecycleObserver=new MutationObserver(()=>{
    if(!viewport.isConnected || communityNode('groupsPanel').hidden || !communityNode('newsScreen').classList.contains('show')){
      resizeObserver.disconnect();lifecycleObserver.disconnect();cancelAnimationFrame(scrollFrame);
    }
  });
  lifecycleObserver.observe(panel,{childList:true});
  lifecycleObserver.observe(communityNode('groupsPanel'),{attributes:true,attributeFilter:['hidden']});
  lifecycleObserver.observe(communityNode('newsScreen'),{attributes:true,attributeFilter:['class']});
  let newest=null, loadingThread=false, olderButton=null;
  const refresh=communityButton('Show new messages',()=>loadThread(true));
  refresh.hidden=true;viewport.after(refresh);
  async function loadThread(forceBottom=false){
    if(loadingThread || !rows.isConnected || currentUser?.id!==viewer)return;
    loadingThread=true;
    try {
    const {data} = await communityData(supabaseClient.from('collector_group_messages')
      .select('id,body,photo_path,reply_to,created_at,profile_id,community_profiles(id,display_name,avatar_style,avatar_initials)')
      .eq('group_id',group.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(limit + 1));
    const hasOlder = data.length > limit;
    if (hasOlder) data.pop();
    const ids = [...new Set([currentUser?.id,...data.map(m=>m.profile_id)].filter(Boolean))];
    const members = ids.length ? (await communityData(supabaseClient.from('collector_group_members').select('profile_id,role').eq('group_id',group.id).in('profile_id',ids))).data : [];
    const roles = new Map(members.map(m=>[m.profile_id,m.role]));
    if (!rows.isConnected || currentUser?.id !== viewer) return;
    const byId = new Map(data.map(m=>[m.id,m]));
    const photoPaths=data.map(m=>m.photo_path).filter(Boolean);
    const signedPhotos=photoPaths.length ? await supabaseClient.storage.from('bullion-group-photos').createSignedUrls(photoPaths,120) : {data:[]};
    if (!rows.isConnected || currentUser?.id!==viewer) return;
    const photoUrls=new Map((signedPhotos.data||[]).filter(p=>p.signedUrl).map(p=>[p.path,p.signedUrl]));
    const nextRows=document.createDocumentFragment();
    let previousDay = '';
    for (const message of data.reverse()) {
      const date = new Date(message.created_at);
      const day = date.toLocaleDateString();
      if (day !== previousDay) {
        const today = new Date().toLocaleDateString();
        nextRows.append(communityElement('div','communityChatDay',day === today ? 'Today' : date.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})));
        previousDay = day;
      }
      const row = communityElement('article','communityPostBody communityGroupMessage');
      row.dataset.own = String(message.profile_id === viewer);
      row.id='group-message-'+message.id;
      const name = message.community_profiles?.display_name || 'Collector';
      const role = roles.get(message.profile_id) || 'former member';
      const byline = communityButton(name+' | '+role[0].toUpperCase()+role.slice(1),() => {
        openBullionNewsSection('community'); void showBullionGallery(message.profile_id===currentUser?.id?'mine':'profile',message.profile_id);
      },'communityAuthor');
      byline.prepend(communityAvatar(message.community_profiles || {id:message.profile_id,display_name:name}));
      row.append(byline);
      const original=byId.get(message.reply_to);
      if(original) row.append(communityButton((original.community_profiles?.display_name || 'Collector')+' · '+(original.body || 'Photo').slice(0,100),() => communityNode('group-message-'+original.id)?.scrollIntoView({block:'center'}),'communityChatQuote'));
      else if(message.reply_to) row.append(communityElement('small','communityChatQuote','Earlier message'));
      const timestamp = communityElement('small','',date.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}));
      timestamp.title = date.toLocaleString();
      if(message.photo_path) {
        const url=photoUrls.get(message.photo_path);
        if(url){const photo=communityElement('img'); photo.alt='Group photo'; photo.loading='eager'; photo.decoding='async'; photo.addEventListener('load',pinBottom,{once:true}); photo.src=url;
          const button=communityButton('',()=>openCommunityPhoto(photo),'communityGroupPhoto'); button.setAttribute('aria-label','Enlarge group photo');button.append(photo);row.append(button);
        } else row.append(communityElement('small','','Photo unavailable'));
      }
      if(message.body) row.append(communityElement('p','',message.body));
      const footer = communityElement('div','communityChatFooter');
      const reply = communityButton('',()=>{parent=message.id; replyPreview=name+' · '+(message.body || 'Photo').slice(0,100); replyLabel.textContent=replyPreview; replyBar.hidden=false; field.focus();},'communityProfileAction');
      reply.setAttribute('aria-label','Reply to '+name);
      const replyIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');
      replyIcon.setAttribute('viewBox','0 0 24 24'); replyIcon.setAttribute('aria-hidden','true');
      const replyPath=document.createElementNS('http://www.w3.org/2000/svg','path');
      replyPath.setAttribute('d','M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2');
      replyPath.setAttribute('fill','none'); replyPath.setAttribute('stroke','currentColor'); replyPath.setAttribute('stroke-width','1.8'); replyPath.setAttribute('stroke-linecap','round'); replyPath.setAttribute('stroke-linejoin','round'); replyIcon.append(replyPath); reply.append(replyIcon);
      footer.append(timestamp,reply);
      const menu=communityOptions('Message actions');
      if (message.profile_id !== currentUser?.id) {
        menu.append(communityButton('Report message',() => reportCollectorGroup(group,message.id)),
          communityButton('Block collector',() => blockBullionCollector(message.profile_id,async () => {
            if (rows.isConnected && currentUser?.id === viewer) {
              const next = snapshot();
              if (next.parent === message.id) { next.parent = null; next.replyPreview = ''; next.placeholder = 'Message the group…'; }
              next.mentions = next.mentions.filter(([,id]) => id !== message.profile_id);
              await showCollectorChat(group,next);
            }
          })));
      }
      if (message.profile_id===currentUser?.id || ['owner','leader'].includes(roles.get(currentUser?.id))) {
        menu.append(communityButton('Remove message',async () => {
          if (!window.confirm('Remove this message?')) return;
          try { await communityData(supabaseClient.rpc('collector_group_remove_message',{mid:message.id})); if(row.isConnected && currentUser?.id === viewer) {followBottom=true;await loadThread(true);} }
          catch { status.textContent='Couldn’t remove this message.'; }
        }));
      }
      footer.append(menu); row.append(footer);
      nextRows.append(row);
    }
    const oldTop=viewport.scrollTop;
    if(forceBottom)followBottom=true;
    rows.replaceChildren(nextRows);
    status.textContent=data.length?'':'Start the conversation.';
    newest=data.at(-1)?.id;
    olderButton?.remove();olderButton=null;
    refresh.hidden=true;
    if(followBottom){viewport.scrollTop=viewport.scrollHeight;pinBottom();}
    else viewport.scrollTop=oldTop;
    if (hasOlder) {
      const older = communityButton('Load older messages',async () => {
        if (currentUser?.id !== viewer || !rows.isConnected) return;
        const anchor = data[0]?.id;
        await showCollectorChat(group,{...snapshot(),limit:limit+100,keepPosition:true});
        const row = anchor && communityNode('group-message-'+anchor);
        if (row && currentUser?.id === viewer) {
          const nextViewport=row.closest('.communityChatViewport');
          if(nextViewport)nextViewport.scrollTop+=row.getBoundingClientRect().top-nextViewport.getBoundingClientRect().top;
        }
      });
      olderButton=older;rows.before(older);
    }
    if(followBottom){viewport.scrollTop=viewport.scrollHeight;pinBottom();}
    void communityData(supabaseClient.rpc('collector_group_action',{gid:group.id,action:'read'})).catch(()=>{});
    }catch{status.textContent='Couldn’t refresh this conversation. Try again.';refresh.hidden=false;}
    finally{loadingThread=false;}
  }
  await loadThread(!state.keepPosition);
    async function checkUpdates() {
      if (!rows.isConnected || communityNode('groupsPanel').hidden || !communityNode('newsScreen').classList.contains('show') || currentUser?.id !== viewer) return;
      try {
        if (!document.hidden) {
          const result=await supabaseClient.from('collector_group_messages').select('id').eq('group_id',group.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1);
          if (!rows.isConnected || currentUser?.id !== viewer) return;
          if (!result.error && result.data[0]?.id !== newest) {
            const nearLatest=viewport.scrollHeight-viewport.scrollTop-viewport.clientHeight<100;
            const busy=preparingPhoto || send.disabled || attachment || parent || field.value.trim() || composer.contains(document.activeElement) || document.querySelector('dialog[open]') || rows.querySelector('details[open]');
            if (nearLatest && !busy && !document.hidden && !communityNode('groupsPanel').hidden && communityNode('newsScreen').classList.contains('show')) {
              await loadThread(true);
            }
            refresh.hidden=false;
          }
        }
      } catch { /* Retry transient connection failures on the next poll. */ }
      if (rows.isConnected && currentUser?.id === viewer) setTimeout(checkUpdates,5000);
    }
    setTimeout(checkUpdates,5000);
}

function reportCollectorGroup(group,messageId=null) {
  const reason=communityElement('textarea');
  reason.required=true;
  reason.maxLength=240;
  openCommunityDialog(messageId?'Report message':'Report group',[communityFormField('Reason',reason)],'Send report',async () => {
    await communityData(supabaseClient.rpc('collector_group_report',{gid:group.id,mid:messageId,explanation:reason.value}));
    window.alert('Report sent to Community moderators.');
  });
}

function renderGroupReports(reports) {
  const section=communityElement('section','communityFeed');
  const reviewer=currentUser?.id;
  section.append(communityElement('h3','','Group reports'));
  for(const report of reports) {
    const card=communityElement('article','communityPostBody');
    card.append(communityElement('strong','',report.group_name));
    if(report.message_id) {
      if(report.message_body) card.append(communityElement('p','',report.message_body));
      const preview=communityElement('div','communityGroupReviewPhoto');
      preview.setAttribute('aria-live','polite');
      card.append(preview);
      async function loadReportedPhoto(open=false) {
        if (!card.isConnected || currentUser?.id!==reviewer) return;
        preview.replaceChildren(communityElement('small','','Checking attachment…'));
        try {
          const {data:path,error}=await supabaseClient.rpc('collector_group_report_photo',{report:report.id});
          if(error) throw error;
          if (!card.isConnected || currentUser?.id!==reviewer) return;
          if (!path) {
            preview.replaceChildren();
            if(!report.message_body) preview.append(communityElement('small','','Reported message or picture is no longer available.'));
            return;
          }
          const signed=await supabaseClient.storage.from('bullion-group-photos').createSignedUrl(path,120);
          if(signed.error || !signed.data?.signedUrl) throw signed.error || Error('Photo unavailable');
          if (!card.isConnected || currentUser?.id!==reviewer) return;
          const photo=communityElement('img'); photo.alt='Reported group picture'; photo.src=signed.data.signedUrl;
          photo.onerror=()=>{
            if(photo.isConnected) preview.replaceChildren(communityButton('Reload picture',()=>loadReportedPhoto(),'communityProfileAction'));
          };
          const button=communityButton('',()=>loadReportedPhoto(true),'communityGroupReviewPhotoButton');
          button.setAttribute('aria-label','Enlarge reported picture');
          button.append(photo);
          preview.replaceChildren(communityElement('small','','Reported picture · Moderator review'),button);
          if(open) openCommunityPhoto(photo);
        } catch {
          if(card.isConnected && currentUser?.id===reviewer) preview.replaceChildren(communityElement('small','','Unable to load reported picture.'),communityButton('Retry',()=>loadReportedPhoto(),'communityProfileAction'));
        }
      }
      // Do not retrieve reported media until the moderator explicitly requests it.
      preview.append(communityButton('Check picture attachment',()=>loadReportedPhoto(),'communityProfileAction'));
    }
    card.append(communityElement('p','','Reason: '+report.reason));
    for (const remove of [false,true]) {
      const label=remove?(report.message_id?'Remove message':'Remove group'):'Resolve report';
      card.append(communityButton(label,async () => {
        if(remove && !window.confirm(label+' from '+report.group_name+'?')) return;
        try {
          await communityData(supabaseClient.rpc('collector_group_review',{report:report.id,remove_content:remove}));
          await loadBullionGallery();
        } catch {communityStatus('Couldn’t update this report.');}
      }));
    }
    section.append(card);
  }
  return section;
}

function attachCollectorMentionPicker(form,field,findCandidates) {
  const picker = communityElement('div', 'communityMentionPicker');
  const selected = new Map();
  let timer;
  let searchVersion = 0;
  function closePicker() {
    clearTimeout(timer);
    searchVersion++;
    picker.replaceChildren();
  }
  form.addEventListener('focusout', event => {
    if (!form.contains(event.relatedTarget)) closePicker();
  });
  field.addEventListener('keydown', event => {
    if (event.key === 'Escape') closePicker();
    if (event.key === 'ArrowDown' && picker.firstChild) {
      event.preventDefault();
      picker.firstChild.focus();
    }
  });
  field.addEventListener('input', () => {
    closePicker();
    const end = field.selectionStart;
    const match = field.value.slice(0,end).match(/(?:^|\s)@([^@\n]{0,32})$/);
    if (!match) return;
    const start = end - match[1].length - 1;
    const version = searchVersion;
    timer = setTimeout(async () => {
      try {
        const {data} = await communityData(findCandidates(match[1]));
        if (version !== searchVersion || end !== field.selectionStart) return;
        for (const profile of data) {
          const token = '@' + profile.display_name;
          const choice = communityButton(token, () => {
            field.setRangeText(token + ' ', start, end, 'end');
            selected.set(token, profile.id);
            closePicker();
            field.focus();
          }, 'communityAuthor');
          choice.onpointerdown = event => event.preventDefault();
          picker.append(choice);
        }
      } catch { closePicker(); }
    }, 150);
  });
  return {picker,selected,closePicker};
}
