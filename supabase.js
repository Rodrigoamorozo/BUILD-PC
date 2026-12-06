// supabase.js
// Conexão do site com o Supabase: peças (banco de dados) e conta (login).
// URL e chave pública (anon) ficam em Project Settings > API, no supabase.com.
// A chave "anon" pode ficar no front-end — quem protege os dados é a RLS.

const SUPABASE_URL = 'https://bsunzvivyfalkstyxpno.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJzdW56dml2eWZhbGtzdHl4cG5vIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc0NjgwMjEsImV4cCI6MjEwMzA0NDAyMX0.mt9lppz7_VCvQxduoD_ovl5jLdPwo8UUEXtFvDR7iTE';

const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---------------------------------------------------------------
// PEÇAS (banco de dados)
// ---------------------------------------------------------------

// Guarda o último erro de banco pra a tela de montagem poder avisar que
// caiu no modo "peças de exemplo" (em vez de falhar em silêncio).
let ultimoErroBanco = null;

// Só as colunas que o site realmente usa. Trazer "*" baixava 151 KB; assim
// são ~87 KB (42% menos) — e cada coluna nova aqui precisa ser usada no build.js.
const COLUNAS_PECA = [
  'id', 'categoria', 'nome', 'marca', 'preco',
  'socket', 'tipo_memoria', 'potencia_w', 'desempenho_idx',
  'comprimento_mm', 'formato', 'gpu_max_mm', 'formatos_compativeis',
  'specs', 'imagem_url',
  'desempenho_status', 'origem', 'link_compra', 'preco_usd', 'frete_estimado', 'prazo_dias', 'tipo_modulo', 'preco_status',
  'slots_memoria', 'suporta_nvme', 'tipo_conexao'
].join(',');

// Cache do catálogo no navegador (30 min): quem volta ou troca de página não baixa
// tudo de novo, e o banco aguenta mais visitas. Para ver uma edição na hora, abra a
// página com ?atualizar=1 no endereço. Se o banco cair, usa a cópia guardada.
const CACHE_PECAS_CHAVE = 'buildpc:pecas:' + COLUNAS_PECA.length;
const CACHE_PECAS_MS = 30 * 60 * 1000;

function lerCachePecas() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_PECAS_CHAVE));
    return c && Array.isArray(c.dados) && c.dados.length ? c : null;
  } catch {
    return null;
  }
}

// Busca todas as peças da tabela "pecas"
async function buscarPecas() {
  ultimoErroBanco = null;

  const cache = lerCachePecas();
  const forcar = /[?&]atualizar=1\b/.test(location.search);
  if (cache && !forcar && Date.now() - cache.t < CACHE_PECAS_MS) return cache.dados;

  const { data, error } = await db.from('pecas').select(COLUNAS_PECA);
  if (error) {
    ultimoErroBanco = error.message;
    console.error('Erro ao buscar peças:', error.message);
    return cache ? cache.dados : [];
  }
  try {
    localStorage.setItem(CACHE_PECAS_CHAVE, JSON.stringify({ t: Date.now(), dados: data }));
  } catch { /* armazenamento cheio ou bloqueado: segue sem cache */ }
  return data;
}

// Busca só as peças de uma categoria (ex: "cpu", "placa-mae")
async function buscarPecasPorCategoria(categoria) {
  const { data, error } = await db.from('pecas').select(COLUNAS_PECA).eq('categoria', categoria);
  if (error) {
    console.error('Erro ao buscar peças:', error.message);
    return [];
  }
  return data;
}
async function buscarBenchmarksDoPar(cpuId, gpuId) {
  const { data, error } = await db
    .from('benchmarks_pares')
    .select(`
      id,
      cpu_id,
      gpu_id,
      jogo,
      resolucao,
      qualidade,
      fps_medio,
      fps_1_low,
      limitante_medido,
      fonte,
      fonte_url,
      data_teste,
      metodologia
    `)
    .eq('cpu_id', cpuId)
    .eq('gpu_id', gpuId)
    .order('data_teste', { ascending: false });

  if (error) {
    console.error('Erro ao buscar benchmarks:', error.message);
    throw error;
  }

  return data || [];
}


// ---------------------------------------------------------------
// CONTA (login) — usadas por auth.js, conta.js e perfil.js
// Todas devolvem { ok: true } ou { ok: false, mensagem } (nunca lançam
// erro de login/senha; só falha de rede cai no catch de quem chamou).
// ---------------------------------------------------------------

// Traduz os erros do Supabase Auth pra mensagens em português.
function traduzirErroAuth(erro) {
  const codigo = erro && erro.code;
  const msg = ((erro && erro.message) || '').toLowerCase();

  if (codigo === 'invalid_credentials' || msg.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (codigo === 'email_not_confirmed' || msg.includes('email not confirmed')) return 'Esse e-mail ainda não foi confirmado. Confira sua caixa de entrada.';
  if (codigo === 'user_already_exists' || msg.includes('already registered')) return 'Já existe uma conta com esse e-mail. Tente entrar.';
  if (codigo === 'weak_password' || msg.includes('at least')) return 'O servidor recusou essa senha por ser curta ou fraca demais. Tente uma maior, com letras e números.';
  if (codigo === 'same_password' || msg.includes('different from the old')) return 'A nova senha precisa ser diferente da atual.';
  if (codigo === 'email_address_invalid' || msg.includes('invalid format') || msg.includes('is invalid')) return 'Esse e-mail não parece válido.';
  if (codigo === 'signup_disabled' || msg.includes('signups not allowed')) return 'O cadastro de novas contas está desativado no momento.';
  if (codigo === 'over_email_send_rate_limit' || codigo === 'over_request_rate_limit' || msg.includes('rate limit')) return 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.';
  if (msg.includes('failed to fetch') || msg.includes('network')) return 'Não deu pra conectar ao servidor. Confira sua internet (ou se o projeto do Supabase está ativo).';
  return 'Algo deu errado: ' + (erro && erro.message ? erro.message : 'erro desconhecido') + '.';
}

// Sessão atual (ou null se ninguém logado)
async function sessaoAtual() {
  const { data, error } = await db.auth.getSession();
  if (error) throw error;
  return data.session || null;
}

// Nome pra mostrar no menu: nome salvo no perfil, senão o começo do e-mail.
function nomeExibicao(user) {
  const nome = ((user && user.user_metadata && user.user_metadata.nome) || '').trim();
  if (nome) return nome;
  const email = (user && user.email) || '';
  return email.split('@')[0] || 'Conta';
}

async function entrarComEmail(email, senha) {
  const { error } = await db.auth.signInWithPassword({ email, password: senha });
  if (error) return { ok: false, mensagem: traduzirErroAuth(error) };
  return { ok: true };
}

async function criarConta(email, senha, nome) {
  const { data, error } = await db.auth.signUp({
    email,
    password: senha,
    options: { data: { nome: (nome || '').trim() } },
  });
  if (error) return { ok: false, mensagem: traduzirErroAuth(error) };

  // Com "Confirm email" LIGADO no Supabase, o cadastro funciona mas não
  // devolve sessão: a pessoa só entra depois de clicar no link do e-mail.
  if (!data.session) {
    return {
      ok: false,
      mensagem: 'Conta criada! Enviamos um link de confirmação pro seu e-mail — clique nele e depois entre. ' +
        '(Pra entrar direto, desligue "Confirm email" em Authentication > Providers > Email, no Supabase.)',
    };
  }
  return { ok: true };
}

// Manda o link de "esqueci minha senha". O link volta pra perfil.html,
// onde a pessoa já chega logada e pode trocar a senha.
async function redefinirSenha(email) {
  const redirectTo = new URL('perfil.html', window.location.href).href;
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) return { ok: false, mensagem: traduzirErroAuth(error) };
  return { ok: true };
}

async function sair() {
  const { error } = await db.auth.signOut();
  if (error) throw error;
}

async function atualizarNome(nome) {
  const { error } = await db.auth.updateUser({ data: { nome: (nome || '').trim() } });
  if (error) return { ok: false, mensagem: traduzirErroAuth(error) };
  return { ok: true };
}

// ---- Feedback (tabela "feedback": o site só consegue inserir, nunca ler) ----
async function enviarFeedback({ tipo, mensagem, email, pagina }) {
  const { error } = await db.from('feedback').insert({ tipo, mensagem, email, pagina });
  if (error) return { ok: false, mensagem: 'Não deu pra enviar: ' + error.message };
  return { ok: true };
}

// ---- Foto de perfil (Storage, bucket público "avatars", 1 pasta por usuário) ----
const PREFIXO_AVATAR = SUPABASE_URL + '/storage/v1/object/public/avatars/';

// Só aceita URL do nosso próprio bucket (o metadata do usuário é editável por ele).
function urlAvatarSegura(user) {
  const url = user && user.user_metadata && user.user_metadata.avatar_url;
  return typeof url === 'string' && url.startsWith(PREFIXO_AVATAR) ? url : null;
}

async function enviarAvatar(user, blob) {
  const caminho = `${user.id}/${Date.now()}.jpg`;
  const { error } = await db.storage.from('avatars').upload(caminho, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) return { ok: false, mensagem: 'Não deu pra enviar a foto: ' + error.message };

  const antiga = urlAvatarSegura(user);
  const url = PREFIXO_AVATAR + caminho;
  const { error: erroMeta } = await db.auth.updateUser({ data: { avatar_url: url } });
  if (erroMeta) return { ok: false, mensagem: traduzirErroAuth(erroMeta) };
  if (antiga) await db.storage.from('avatars').remove([antiga.slice(PREFIXO_AVATAR.length)]);
  return { ok: true, url };
}

async function removerAvatar(user) {
  const antiga = urlAvatarSegura(user);
  const { error } = await db.auth.updateUser({ data: { avatar_url: null } });
  if (error) return { ok: false, mensagem: traduzirErroAuth(error) };
  if (antiga) await db.storage.from('avatars').remove([antiga.slice(PREFIXO_AVATAR.length)]);
  return { ok: true };
}

async function alterarSenha(novaSenha) {
  const { error } = await db.auth.updateUser({ password: novaSenha });
  if (error) return { ok: false, mensagem: traduzirErroAuth(error) };
  return { ok: true };
}
