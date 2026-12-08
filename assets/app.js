(() => {
const C = window.ADMIN_CONFIG, sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
const $ = s => document.querySelector(s);
const h = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; }; // textContent-safe
let me = null;
const Admin = window.Admin = { sb, h, $, mods: [], routes: {}, me: () => me };
const show = id => ['login', 'denied', 'app'].forEach(x => $('#' + x).hidden = x !== id);
const errMsg = e => e?.message === 'forbidden' ? 'Sem permissão.' : (e?.message || 'Erro de consulta.');
Admin.errMsg = errMsg; Admin.can = p => !!me && (me.role === 'admin' || me.permissions.includes(p));

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return show('login');
  const { data, error } = await sb.rpc('admin_claim_session');
  if (error || !data) { await sb.auth.signOut(); return show('denied'); }
  me = data; $('#who').textContent = `${me.email} · ${me.role === 'admin' ? 'Gerente' : 'Funcionário'}`;
  const can = p => me.role === 'admin' || me.permissions.includes(p);
  const items = [['dashboard', 'Dashboard', 'dashboard.view', 'dashboard'], ['stores', 'Lojas', 'stores.view', 'stores'], ...Admin.mods.map(m => [m.id, m.title, m.perm, m.icon])].filter(i => can(i[2]));
  $('#nav').replaceChildren(...items.map(i => Admin.navItem(i)));
  show('app'); route();
}
function route() {
  const r = location.hash.slice(1).split('?')[0] || 'dashboard';
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.id === 'n-' + r));

  // A rota principal de Lojas sempre usa o renderizador deste arquivo.
  // Isso impede que um módulo registrado posteriormente sobrescreva a tela.
  if (r === 'stores') return stores();
  const routes = { dashboard, ...Admin.routes };
  (routes[r] || dashboard)();
}
async function dashboard() {
  const v = $('#view');
  v.replaceChildren(h('div', { className: 'grid' }, ...Array(10).fill().map(() => h('div', { className: 'skel' }))));

  // Mantém os indicadores gerais na RPC do Dashboard e consulta o total de
  // produtos ativos pela mesma RPC/filtro usado na listagem de Produtos.
  // p_limit: 1 evita carregar a lista inteira; data.total contém a contagem.
  const canViewProducts = Admin.can('products.view');
  const [{ data, error }, activeProductsResult] = await Promise.all([
    sb.rpc('admin_dashboard_counts'),
    canViewProducts
      ? sb.rpc('admin_list', {
          p_kind: 'products',
          p_status: 'active',
          p_search: '',
          p_limit: 1,
          p_offset: 0
        })
      : Promise.resolve({ data: null, error: null })
  ]);
  const { data: activeProductsData, error: activeProductsError } = activeProductsResult;

  if (error) return v.replaceChildren(h('p', { className: 'err', textContent: errMsg(error) }));

  const activeProductsCount = !canViewProducts || activeProductsError
    ? '—'
    : String(activeProductsData?.total ?? 0);
  const cards = [
    ['users', 'Usuários', '#users'],
    ['users_paused', 'Contas pausadas', '#users?s=paused'],
    ['stores_pending', 'Lojas pendentes', '#stores?s=pendente'],
    ['stores_active', 'Lojas ativas', '#stores?s=ativa'],
    ['stores_suspended', 'Suspensas/rejeitadas', '#stores?s=suspensa'],
    ['products_active', 'Produtos Ativos', '#products?s=active', activeProductsCount],
    ['products_paused', 'Produtos Pausados', '#products?s=paused'],
    ['product_reports_open', 'Denúncias abertas', '#reports?s=pending'],
    ['feedback_open', 'Feedbacks abertos', '#feedback?s=pending'],
    ['payouts_requested', 'Saques pendentes', '#payouts?s=requested']
  ];

  v.replaceChildren(h('div', { className: 'grid' }, ...cards.map(([key, label, href, value]) =>
    h('a', { className: 'card', href },
      h('b', { textContent: value ?? String(data[key] ?? 0) }),
      h('span', { textContent: label })
    )
  )));

  if (activeProductsError) {
    v.append(h('p', {
      className: 'muted',
      textContent: `Não foi possível carregar a contagem de Produtos Ativos: ${errMsg(activeProductsError)}`
    }));
  }

  Admin.afterDashboard && Admin.afterDashboard(v);
}
function normalizeAdminStoreSlug(value) {
  return String(value ?? '').trim().replace(/^@+/, '').toLowerCase();
}
function adminStoreSlugError(error) {
  const message = String(error?.message || error || '');
  const known = {
    forbidden: 'Apenas Gerentes podem alterar o @ de uma loja.',
    AUTH_REQUIRED: 'Sua sessão expirou. Entre novamente no painel.',
    STORE_CURRENT_SLUG_REQUIRED: 'Informe o @ atual da loja.',
    STORE_NOT_FOUND: 'Não foi encontrada uma loja com esse @ atual. Confira se digitou o @ atual sem espaços.',
    STORE_OWNER_NOT_FOUND: 'A loja não possui um proprietário válido para receber a notificação.',
    STORE_OLD_SLUG_MISSING: 'A loja encontrada está sem slug atual cadastrado. Corrija o cadastro antes de alterá-lo.',
    STORE_SLUG_INVALID: 'O novo @ é inválido. Use de 3 a 40 caracteres, com letras minúsculas, números e hífens entre palavras.',
    STORE_SLUG_RESERVED: 'Esse @ é reservado pela Ecomme e não pode ser utilizado.',
    STORE_SLUG_UNAVAILABLE: 'Esse @ já está em uso ou reservado por outra loja.',
    STORE_SLUG_SAME: 'O novo @ precisa ser diferente do atual.'
  };
  const key = Object.keys(known).find(code => message.includes(code));
  if (key) return known[key];

  // Mostra também código, detalhes e dica enviados pelo PostgreSQL/PostgREST.
  // Isso evita mascarar erros de coluna, migração ausente ou schema cache.
  const parts = [];
  if (error?.code) parts.push(`Código: ${error.code}`);
  if (message) parts.push(message);
  if (error?.details) parts.push(`Detalhes: ${error.details}`);
  if (error?.hint) parts.push(`Dica: ${error.hint}`);
  return parts.join('\n') || 'Não foi possível alterar o @. Verifique a configuração do Supabase.';
}
function openAdminStoreSlugDialog(reload) {
  // A interface não bloqueia a abertura pelo valor de `me.role`, pois o
  // formato retornado por admin_claim_session pode variar entre versões.
  // A autorização real é sempre validada no PostgreSQL pela RPC.
  const d = $('#dlg');
  const currentInput = h('input', { type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'Ex.: loja-atual' });
  const newInput = h('input', { type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'Ex.: novo-nome', maxlength: 41 });
  const preview = h('p', { className: 'muted slug-preview', textContent: 'O novo @ da loja aparecerá aqui.' });
  const msg = h('p', { className: 'err', role: 'status', 'aria-live': 'polite' });
  const cancel = h('button', { className: 'ghost', textContent: 'Cancelar', onclick: () => d.close() });
  const submit = h('button', { className: 'btn', textContent: 'Confirmar alteração', onclick: changeSlug });
  const field = (label, input, hint) => h('label', { className: 'slug-field' },
    h('span', { textContent: label }), input,
    ...(hint ? [h('small', { className: 'muted', textContent: hint })] : []));

  function updatePreview() {
    const slug = normalizeAdminStoreSlug(newInput.value);
    preview.textContent = slug ? `Novo identificador: @${slug}` : 'O novo @ da loja aparecerá aqui.';
  }
  async function changeSlug() {
    const currentSlug = normalizeAdminStoreSlug(currentInput.value);
    const newSlug = normalizeAdminStoreSlug(newInput.value);
    msg.textContent = '';

    if (!currentSlug) { msg.textContent = 'Informe o @ atual da loja.'; currentInput.focus(); return; }
    if (!newSlug) { msg.textContent = 'Informe o novo @ da loja.'; newInput.focus(); return; }
    if (newSlug.length < 3 || newSlug.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(newSlug)) {
      msg.textContent = 'O novo @ deve ter de 3 a 40 caracteres: letras minúsculas, números e hífens entre palavras.';
      newInput.focus(); return;
    }
    if (currentSlug === newSlug) { msg.textContent = 'O novo @ precisa ser diferente do atual.'; newInput.focus(); return; }

    submit.disabled = true;
    submit.textContent = 'Alterando…';
    currentInput.disabled = true;
    newInput.disabled = true;
    let response;
    try {
      response = await sb.rpc('admin_change_store_slug', {
        p_current_slug: currentSlug,
        p_new_slug: newSlug
      });
    } catch (error) {
      response = { error };
    }
    const { data, error } = response || {};
    if (error) {
      msg.style.whiteSpace = 'pre-wrap';
      msg.textContent = adminStoreSlugError(error);
      submit.disabled = false;
      submit.textContent = 'Confirmar alteração';
      currentInput.disabled = false;
      newInput.disabled = false;
      return;
    }

    // Exige confirmação emitida pelo SQL somente depois de reler o slug
    // persistido. Respostas antigas da RPC não podem gerar falso sucesso.
    const persistedSlug = normalizeAdminStoreSlug(data?.persisted_slug);
    const persistenceConfirmed = data?.persistence_verified === true
      && persistedSlug === newSlug;
    const notificationConfirmed = data?.notification_sent === true;
    if (!data || data.success !== true || data.changed !== true
        || !persistenceConfirmed || !notificationConfirmed) {
      msg.style.whiteSpace = 'pre-wrap';
      msg.textContent = data?.message
        || 'O banco não confirmou a gravação do novo @ e da notificação. Nenhuma mensagem de sucesso foi exibida. Reaplique a migração SQL de correção.';
      submit.disabled = false;
      submit.textContent = 'Confirmar alteração';
      currentInput.disabled = false;
      newInput.disabled = false;
      return;
    }

    const changedOldSlug = data.old_slug || currentSlug;
    const changedNewSlug = data.new_slug || newSlug;
    if (normalizeAdminStoreSlug(changedNewSlug) !== persistedSlug) {
      msg.style.whiteSpace = 'pre-wrap';
      msg.textContent = 'O slug retornado pelo banco não corresponde ao slug solicitado. A operação não será apresentada como concluída.';
      submit.disabled = false;
      submit.textContent = 'Confirmar alteração';
      currentInput.disabled = false;
      newInput.disabled = false;
      return;
    }
    d.close();
    Admin.toast(data.changed === false
      ? `A loja já utiliza @${changedNewSlug}. Nenhuma alteração foi necessária.`
      : `@${changedOldSlug} foi alterado para @${changedNewSlug}. Notificação oficial enviada ao proprietário.`);
    if (typeof reload === 'function') await reload();
  }

  currentInput.addEventListener('keydown', e => { if (e.key === 'Enter') newInput.focus(); });
  newInput.addEventListener('input', updatePreview);
  newInput.addEventListener('keydown', e => { if (e.key === 'Enter') changeSlug(); });
  d.replaceChildren(
    h('h2', { textContent: 'Alterar @ de uma loja' }),
    h('p', { className: 'muted', textContent: 'Informe o nome de usuário atual da loja e, em seguida, o novo identificador que será utilizado no endereço público.' }),
    field('@ atual da loja', currentInput, 'Digite apenas o slug. Também aceitamos o símbolo @ no início.'),
    field('Novo @ da loja', newInput, 'De 3 a 40 caracteres. Use letras minúsculas, números e hífens.'),
    preview,
    h('div', { className: 'slug-admin-warning' },
      h('strong', { textContent: 'Atenção: esta ação é imediata.' }),
      h('p', { textContent: 'O @ anterior ficará reservado por 14 dias. O proprietário receberá uma notificação interna oficial da Ecomme, e uma nova alteração pelo painel da loja ficará bloqueada por 14 dias.' })),
    msg,
    h('div', { className: 'bar' }, submit, cancel)
  );
  d.showModal();
  currentInput.focus();
}

async function stores() {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const sel = h('select', {}, ...[['', 'Todos'], ['pendente', 'Pendentes'], ['ativa', 'Ativas'], ['suspensa', 'Suspensas'], ['rejeitada', 'Rejeitadas']].map(([v, t]) => h('option', { value: v, textContent: t })));
  sel.value = q.get('s') ?? 'pendente';
  const inp = h('input', { placeholder: 'Nome, slug, e-mail ou cidade', 'aria-label': 'Pesquisar lojas' });
  const box = h('div', { className: 'tbl' });
  const verifiedCache = new Map();
  let t;
  const load = async () => {
    box.replaceChildren(h('div', { className: 'skel' }));

    // Existem lojas antigas com status "active" e lojas novas com "ativa".
    // A opção visual "Ativas" precisa consultar as duas grafias para não
    // esconder registros válidos que usam a nomenclatura legada.
    const statusQueries = sel.value === 'ativa' ? ['ativa', 'active'] : [sel.value || null];
    const responses = await Promise.all(statusQueries.map(p_status =>
      sb.rpc('admin_list_stores', {
        p_status,
        p_search: inp.value,
        p_limit: 50,
        p_offset: 0
      })
    ));
    const successful = responses.filter(result => !result.error);
    if (!successful.length) {
      const error = responses.find(result => result.error)?.error;
      return box.replaceChildren(h('p', { className: 'err', textContent: errMsg(error) }));
    }

    let rows = successful.flatMap(result => Array.isArray(result.data?.rows) ? result.data.rows : []);
    if (sel.value === 'ativa') {
      rows = rows.filter(store => ['ativa', 'active'].includes(String(store.status || '').trim().toLowerCase()));
    }

    // A mesma loja pode aparecer nas duas consultas de status. Deduplica pelo
    // ID e mantém o limite visual original de 50 resultados.
    const uniqueRows = [...new Map(rows.map(store => [
      String(store.id ?? store.loja_id ?? store.slug_url ?? `${store.nome_loja || ''}:${store.criado_em || ''}`),
      store
    ])).values()];
    uniqueRows.sort((a, b) => new Date(b.criado_em || 0).getTime() - new Date(a.criado_em || 0).getTime());

    if (!uniqueRows.length) return box.replaceChildren(h('p', { className: 'muted', textContent: 'Nenhuma loja encontrada.' }));

    // Algumas versões da RPC admin_list_stores ainda não incluem a coluna
    // verified no JSON retornado. Usa o valor da lista quando existir e, como
    // fallback, consulta a RPC protegida em pequenos lotes para cada loja.
    const renderedStores = uniqueRows.slice(0, 50).map(s => {
      const storeId = String(s.id ?? s.loja_id ?? '');
      const name = h('span', { className: 'store-list-name' }, h('span', { textContent: s.nome_loja || '—' }));
      const listValue = typeof s.verified === 'boolean' ? s.verified : null;
      const cachedValue = storeId && verifiedCache.has(storeId) ? verifiedCache.get(storeId) : null;
      const currentValue = listValue !== null ? listValue : cachedValue;
      if (storeId && listValue !== null) verifiedCache.set(storeId, listValue);
      s.verified = currentValue;
      if (currentValue === true) name.append(createStoreVerifiedCheck());

      const r = h('tr', { className: 'row' },
        h('td', {}, name),
        h('td', { textContent: s.status || 'pendente' }),
        h('td', { textContent: [s.cidade, s.estado].filter(Boolean).join('/') }),
        h('td', { textContent: (s.criado_em || '').slice(0, 10) })
      );
      r.onclick = () => detail(s, load, (id, value) => verifiedCache.set(String(id), value));
      return { store: s, storeId, name, row: r, known: currentValue !== null };
    });

    box.replaceChildren(h('table', {}, h('tr', {}, ...['Loja', 'Status', 'Cidade', 'Cadastro'].map(x => h('th', { textContent: x }))),
      ...renderedStores.map(item => item.row)));

    // Atualiza os selos sem atrasar a exibição da tabela. Limita a oito RPCs
    // simultâneas para não sobrecarregar o Supabase quando houver 50 lojas.
    const pendingVerification = renderedStores.filter(item => !item.known && item.storeId);
    for (let i = 0; i < pendingVerification.length; i += 8) {
      await Promise.all(pendingVerification.slice(i, i + 8).map(async item => {
        try {
          const { data, error } = await sb.rpc('admin_get_store_verified', { p_loja: item.storeId });
          if (error || data?.ok !== true || typeof data.verified !== 'boolean') return;
          item.store.verified = data.verified;
          verifiedCache.set(item.storeId, data.verified);
          if (data.verified && box.contains(item.name) && !item.name.querySelector('.store-verified-check')) {
            item.name.append(createStoreVerifiedCheck());
          }
        } catch (_) {
          // A ausência de resposta não deve gerar um selo falso.
        }
      }));
    }
  };

  // A ação é montada explicitamente ao lado da pesquisa e nunca depende
  // do cargo retornado ao navegador. A RPC valida Gerente no PostgreSQL.
  const changeSlugButton = h('button', {
    className: 'btn store-slug-action',
    type: 'button',
    textContent: 'Alterar @ da loja',
    title: 'Alterar o nome de usuário de uma loja (somente Gerentes)',
    'aria-label': 'Alterar @ da loja',
    onclick: () => openAdminStoreSlugDialog(load)
  });
  changeSlugButton.hidden = false;

  const toolbar = h('div', { className: 'bar store-search-bar' }, sel, inp, changeSlugButton);
  $('#view').replaceChildren(h('h1', { textContent: 'Lojas' }), toolbar, box);
  sel.onchange = load;
  inp.oninput = () => { clearTimeout(t); t = setTimeout(load, 350); };
  load();
}
function adminStoreVerificationError(error) {
  const message = String(error?.message || error || 'Erro desconhecido.');
  if (message.includes('forbidden')) return 'Você não tem permissão para alterar a verificação desta loja.';
  if (message.includes('not_found')) return 'A loja não foi encontrada.';
  const parts = [];
  if (error?.code) parts.push(`Código: ${error.code}`);
  parts.push(message);
  if (error?.details) parts.push(`Detalhes: ${error.details}`);
  if (error?.hint) parts.push(`Dica: ${error.hint}`);
  return parts.join('\n');
}
function createStoreVerifiedCheck() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'store-verified-check');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Loja verificada');
  svg.setAttribute('focusable', 'false');
  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '11');
  circle.setAttribute('fill', '#60A5FA');
  const check = document.createElementNS(ns, 'path');
  check.setAttribute('d', 'm6.8 12.2 3.3 3.2 7.1-7.1');
  check.setAttribute('fill', 'none');
  check.setAttribute('stroke', '#fff');
  check.setAttribute('stroke-width', '2.2');
  check.setAttribute('stroke-linecap', 'round');
  check.setAttribute('stroke-linejoin', 'round');
  svg.append(circle, check);
  return svg;
}
async function detail(s, reload, onVerifiedChange) {
  const d = $('#dlg'), why = h('textarea', { rows: 2, placeholder: 'Motivo (obrigatório para rejeitar/suspender)', style: 'width:100%' }), msg = h('p', { className: 'err', role: 'status', 'aria-live': 'polite' });
  const storeName = s.nome_loja || 'Loja';
  const title = h('h2', { className: 'store-detail-title' }, document.createTextNode(storeName));
  const verifiedValue = h('span', { textContent: 'Carregando…' });
  let verified = false;
  let verificationLoaded = false;
  const verifiedButton = h('button', {
    className: 'btn store-verified-action',
    type: 'button',
    textContent: 'Carregando verificação…',
    disabled: true,
    onclick: toggleVerified
  });
  const renderVerifiedState = () => {
    title.replaceChildren(document.createTextNode(storeName));
    if (verified) title.append(createStoreVerifiedCheck());
    verifiedValue.textContent = verified ? 'Sim' : 'Não';
    verifiedButton.textContent = verified ? 'Remover Verificado' : 'Adicionar Verificado';
    verifiedButton.classList.toggle('is-verified', verified);
    verifiedButton.disabled = !verificationLoaded || !Admin.can('stores.approve');
  };
  async function toggleVerified() {
    if (!verificationLoaded || !Admin.can('stores.approve')) return;
    const nextValue = !verified;
    msg.textContent = '';
    verifiedButton.disabled = true;
    verifiedButton.textContent = nextValue ? 'Adicionando…' : 'Removendo…';
    let response;
    try {
      response = await sb.rpc('admin_set_store_verified', { p_loja: s.id, p_verified: nextValue });
    } catch (error) {
      response = { error };
    }
    const { data, error } = response || {};
    if (error) {
      msg.style.whiteSpace = 'pre-wrap';
      msg.textContent = adminStoreVerificationError(error);
      renderVerifiedState();
      return;
    }
    if (data?.ok !== true || data?.verified !== nextValue || data?.persisted_verified !== nextValue || (nextValue && data?.notification_sent !== true)) {
      msg.style.whiteSpace = 'pre-wrap';
      msg.textContent = data?.message || (nextValue && data?.notification_sent !== true
        ? 'O selo foi atualizado, mas o banco não confirmou o envio da notificação oficial. A operação será tratada como não concluída.'
        : 'O Supabase não confirmou a gravação do campo verified. A alteração não será apresentada como concluída.');
      renderVerifiedState();
      return;
    }
    verified = nextValue;
    s.verified = nextValue;
    if (typeof onVerifiedChange === 'function') onVerifiedChange(s.id, nextValue);
    renderVerifiedState();
    await reload();
    Admin.toast?.(verified ? 'Loja verificada! Notificação oficial enviada ao proprietário.' : 'Verificação removida da loja.');
  }

  const act = (label, st, bad) => {
    const button = h('button', { className: 'btn' + (bad ? ' bad' : ''), textContent: label });
    button.onclick = async () => {
      msg.textContent = '';
      button.disabled = true;
      button.textContent = 'Salvando…';
      let response;
      try {
        response = await sb.rpc('admin_set_store_status', { p_loja: s.id, p_new: st, p_reason: why.value });
      } catch (error) {
        response = { error };
      }
      const { data, error } = response || {};
      if (error) {
        button.disabled = false;
        button.textContent = label;
        msg.textContent = error.message === 'reason_required' ? 'Informe o motivo (mín. 5 caracteres).' : errMsg(error);
        return;
      }
      if (data?.ok !== true || data?.status !== st) {
        button.disabled = false;
        button.textContent = label;
        msg.textContent = 'O banco não confirmou a atualização do status. Nenhuma confirmação foi exibida.';
        return;
      }
      d.close();
      await reload();
      Admin.toast?.(st === 'suspensa' ? 'Loja suspensa com sucesso.' : st === 'rejeitada' ? 'Loja rejeitada com sucesso.' : 'Loja aprovada com sucesso.');
    };
    return button;
  };
  const cur = s.status || 'pendente', btns = [];
  if (Admin.can('stores.approve')) btns.push(verifiedButton);
  if (cur !== 'ativa' && cur !== 'active') btns.push(act('Aprovar', 'ativa'));
  if (cur === 'ativa' || cur === 'active') btns.push(act('Suspender', 'suspensa', 1)); else if (cur !== 'rejeitada') btns.push(act('Rejeitar', 'rejeitada', 1));
  const f = [['Loja', s.nome_loja], ['Slug', s.slug_url], ['Razão social', s.nome_razao], ['Tipo', s.tipo_pessoa], ['Documento', s.documento], ['E-mail', s.email], ['Telefone', s.telefone],
    ['Cidade/UF', [s.cidade, s.estado].filter(Boolean).join('/')], ['Categoria', s.categoria], ['Status', cur], ['Verificada', verifiedValue], ['Dono (user_id)', s.user_id]];
  d.replaceChildren(title, h('dl', {}, ...f.flatMap(([k, v]) => [h('dt', { textContent: k }), h('dd', {}, v instanceof Node ? v : document.createTextNode(v || '—'))])),
    why, msg, h('div', { className: 'bar store-detail-actions' }, ...btns, h('button', { className: 'ghost', textContent: 'Fechar', onclick: () => d.close() })));
  d.showModal();

  // Busca o estado real no banco, pois a RPC da listagem pode não retornar
  // ainda a coluna nova em todas as versões do painel.
  try {
    const { data, error } = await sb.rpc('admin_get_store_verified', { p_loja: s.id });
    if (error) throw error;
    if (data?.ok !== true || typeof data.verified !== 'boolean') throw new Error('Resposta inválida ao consultar a verificação da loja.');
    verified = data.verified;
    s.verified = verified;
    verificationLoaded = true;
    renderVerifiedState();
  } catch (error) {
    verifiedValue.textContent = 'Indisponível';
    verifiedButton.textContent = 'Verificação indisponível';
    verifiedButton.disabled = true;
    msg.style.whiteSpace = 'pre-wrap';
    msg.textContent = 'Não foi possível consultar a verificação da loja. Confirme se a migração SQL foi executada.\n' + adminStoreVerificationError(error);
  }
}
$('#btn-google').onclick = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin, queryParams: { prompt: 'select_account' } } });
$('#btn-out').onclick = async () => { await sb.auth.signOut(); location.hash = ''; show('login'); };
$('#btn-back').onclick = () => show('login');
$('#btn-theme').onclick = () => { const r = document.documentElement, n = { undefined: 'light', light: 'dark', dark: undefined }[r.dataset.theme];
  n ? r.dataset.theme = n : delete r.dataset.theme; try { n ? localStorage.setItem('ecomme-theme', n) : localStorage.removeItem('ecomme-theme'); } catch (e) {} };
addEventListener('hashchange', () => me && route()); addEventListener('DOMContentLoaded', boot);
})();
