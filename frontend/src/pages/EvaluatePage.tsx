import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { Municipality, Secretary, State, StateWithDetails } from '../types/api'
import { Alert, Button, Card, CardHeader, Field, Input, Select, Textarea, Spinner } from '../components/ui'
import { Speedometer } from '../components/Speedometer'
import { cn } from '../lib/cn'
import { feedbackTypeLabel } from '../lib/format'

const RATINGS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const FEEDBACK_TYPES = ['RECLAMACAO', 'SUGESTAO', 'SOLICITACAO', 'ELOGIO'] as const

type Step = 'target' | 'identity' | 'details' | 'result'

interface MetaState {
  states: StateWithDetails[]
}

export function EvaluatePage() {
  const [params] = useSearchParams()
  const { municipalitySlug: municipalitySlugParam } = useParams<{ municipalitySlug?: string }>()
  const navigate = useNavigate()

  const [meta, setMeta] = useState<MetaState | null>(null)
  const [loadingMeta, setLoadingMeta] = useState(true)

  useEffect(() => {
    api
      .getMeta()
      .then((m) => setMeta(m))
      .catch(() => setMeta(null))
      .finally(() => setLoadingMeta(false))
  }, [])

  const initialStateCode = params.get('state')
  const initialMunicipalitySlug = (municipalitySlugParam ?? params.get('municipality') ?? '').trim().toLowerCase() || null
  const initialScope = params.get('scope') === 'ESTADO' && !municipalitySlugParam ? 'ESTADO' : 'MUNICIPIO'

  const metadata = useMemo(() => meta ?? { states: [] }, [meta])

  const [step, setStep] = useState<Step>('target')
  const [state, setState] = useState<State | null>(null)
  const [municipalityList, setMunicipalityList] = useState<Municipality[]>([])
  const [municipality, setMunicipality] = useState<Municipality | null>(null)
  const [municipalitySearch, setMunicipalitySearch] = useState('')
  const [secretaries, setSecretaries] = useState<Secretary[]>([])
  const [scope, setScope] = useState<'MUNICIPIO' | 'ESTADO'>(initialScope)
  const [secretary, setSecretary] = useState<string>('')
  const [form, setForm] = useState({
    citizenName: '',
    citizenCpf: '',
    citizenWhatsapp: '',
    bairro: '',
    locationType: 'URBANA' as 'URBANA' | 'RURAL',
    rating: 0,
    feedbackType: 'RECLAMACAO' as (typeof FEEDBACK_TYPES)[number],
    comment: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resolvingMunicipality, setResolvingMunicipality] = useState(false)

  // Resolve /:municipalitySlug (URL direta para QR Code)
  useEffect(() => {
    if (!municipalitySlugParam) return
    let cancelled = false
    setResolvingMunicipality(true)
    setError(null)
    api
      .resolveMunicipality(municipalitySlugParam)
      .then((res) => {
        if (cancelled) return
        setState(res.state)
        setMunicipality(res.municipality)
        setScope('MUNICIPIO')
        setStep('identity')
      })
      .catch((e: Error) => {
        if (cancelled) return
        setError(e.message || 'Município não encontrado. Selecione manualmente abaixo.')
        setStep('target')
      })
      .finally(() => {
        if (!cancelled) setResolvingMunicipality(false)
      })
    return () => {
      cancelled = true
    }
  }, [municipalitySlugParam])

  // Fallback: quando vier por query ?state=&municipality=, define alvo inicial após meta carregar
  useEffect(() => {
    if (municipalitySlugParam) return
    if (!metadata.states.length) return
    if (state) return

    if (initialScope === 'ESTADO' && initialStateCode) {
      const st = metadata.states.find((s) => s.code === initialStateCode.toUpperCase()) ?? null
      if (st) {
        setState(st)
        setScope('ESTADO')
        setStep('identity')
      }
      return
    }

    if (initialStateCode) {
      const st = metadata.states.find((s) => s.code === initialStateCode.toUpperCase()) ?? null
      if (st) setState(st)
    }
  }, [metadata.states, initialStateCode, initialScope, municipalitySlugParam, state])

  useEffect(() => {
    if (!state) return
    api
      .getMunicipalities(state.code)
      .then((res) => {
        setMunicipalityList(res.municipalities)
        // Se veio por query param (?municipality=slug), resolve pelo slug na lista
        if (!municipalitySlugParam && initialMunicipalitySlug) {
          const found = res.municipalities.find((m) => m.slug === initialMunicipalitySlug)
          if (found) {
            setMunicipality(found)
            setScope('MUNICIPIO')
            setStep('identity')
          }
        }
      })
      .catch(() => setMunicipalityList([]))
    api
      .getSecretaries(state.code)
      .then((res) => setSecretaries(res.secretaries))
      .catch(() => setSecretaries([]))
  }, [state, municipalitySlugParam, initialMunicipalitySlug])

  const filteredMunicipalities = useMemo(() => {
    const q = municipalitySearch.trim().toLowerCase()
    if (!q) return municipalityList
    return municipalityList.filter((m) => m.name.toLowerCase().includes(q))
  }, [municipalityList, municipalitySearch])

  function chooseMunicipality(m: Municipality) {
    setMunicipality(m)
    setScope('MUNICIPIO')
    setStep('identity')
    // Atualiza a URL para /<slug-do-municipio> para permitir QR Code/cópia do link
    if (m.slug && municipalitySlugParam !== m.slug) {
      void navigate(`/${m.slug}`, { replace: false })
    }
  }

  function chooseStateLevel() {
    setScope('ESTADO')
    setStep('identity')
  }

  async function handleSubmit() {
    if (!state) return
    if (!form.citizenName.trim() || form.citizenName.trim().length < 2) return setError('Informe seu nome completo.')
    if (!/^\d{10,11}$/.test(form.citizenWhatsapp.replace(/\D/g, ''))) {
      return setError('Informe um WhatsApp válido com DDD (ex.: 83999990000).')
    }
    if (!form.bairro.trim()) return setError('Informe seu bairro.')
    if (!form.rating) return setError('Dê uma nota de 1 a 10.')
    if (form.comment.trim().length < 5) return setError('Conte sua avaliação (mínimo 5 caracteres).')

    setSubmitting(true)
    setError(null)
    try {
      await api.createEvaluation({
        stateCode: state.code,
        scope,
        municipalitySlug: scope === 'MUNICIPIO' ? municipality?.slug : undefined,
        secretaryId: secretary || undefined,
        citizenName: form.citizenName,
        citizenCpf: form.citizenCpf || undefined,
        citizenWhatsapp: form.citizenWhatsapp,
        bairro: form.bairro,
        locationType: form.locationType,
        rating: form.rating,
        feedbackType: form.feedbackType,
        comment: form.comment,
      })
      setStep('result')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao enviar. Tente novamente.')
    } finally {
      setSubmitting(false)
    }
  }

  if (loadingMeta || resolvingMunicipality) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Spinner className="h-8 w-8 text-primary-600" />
      </div>
    )
  }

  if (step === 'result') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-3xl text-emerald-600">✓</div>
        <h1 className="mt-4 text-2xl font-extrabold text-slate-900">Avaliação recebida!</h1>
        <p className="mt-2 text-slate-600">
          Sua nota de <strong>{form.rating}/10</strong> foi registrada. Obrigado por participar e ajudar a melhorar a gestão pública.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link to="/" className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-semibold text-white">Voltar ao início</Link>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700"
          >
            Nova avaliação
          </button>
        </div>
      </div>
    )
  }

  const canChangeTarget = !municipalitySlugParam

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-extrabold text-slate-900">Avaliação de Gestão</h1>
        <p className="mt-1 text-sm text-slate-500">Suas respostas são anônimas e vão direto para a ouvidoria.</p>
        {municipality && scope === 'MUNICIPIO' && (
          <p className="mt-2 inline-flex rounded-full bg-primary-50 px-3 py-1 text-xs font-semibold text-primary-700">
            Município: {municipality.name} ({state?.code})
          </p>
        )}
      </div>

      {error && step !== 'details' && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}

      {/* Passo 0: alvo */}
      {step === 'target' && (
        <Card>
          <CardHeader title="Selecione o alvo da avaliação" subtitle="Escolha o estado e o município" />
          <div className="space-y-4 p-5">
            <Field label="Estado">
              <Select
                value={state?.id ?? ''}
                onChange={(e) => {
                  const s = metadata.states.find((x) => x.id === e.target.value) ?? null
                  setState(s as (State & StateWithDetails) | null)
                  setMunicipality(null)
                }}
              >
                <option value="">Selecione...</option>
                {metadata.states.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                ))}
              </Select>
            </Field>

            {state && scope !== 'ESTADO' && (
              <Field label="Município">
                <Input placeholder="Buscar..." value={municipalitySearch} onChange={(e) => setMunicipalitySearch(e.target.value)} />
                <div className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                  {filteredMunicipalities.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => chooseMunicipality(m)}
                      className="flex w-full justify-between rounded-lg px-3 py-2 text-left text-sm text-slate-700 transition-colors hover:bg-primary-50"
                    >
                      <span>{m.name}</span>
                      <span className="text-primary-600">→</span>
                    </button>
                  ))}
                  {filteredMunicipalities.length === 0 && (
                    <p className="px-2 py-1 text-sm text-slate-400">Nenhum município encontrado.</p>
                  )}
                </div>
              </Field>
            )}

            {state && (
              <div className="flex flex-col gap-2 rounded-lg bg-primary-50 p-3 text-sm">
                <button type="button" onClick={chooseStateLevel} className="flex items-center justify-between font-semibold text-primary-800 hover:text-primary-700">
                  <span>Avaliar o Governo do Estado ({state.code})</span>
                  <span>→</span>
                </button>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Passo 1: Identificação */}
      {step === 'identity' && state && (
        <Card>
          <CardHeader
            title={scope === 'ESTADO' ? `Governo do Estado (${state.name})` : municipality?.name ?? 'Município'}
            action={
              canChangeTarget ? (
                <button type="button" onClick={() => setStep('target')} className="text-xs font-semibold text-primary-600 hover:underline">
                  Trocar
                </button>
              ) : undefined
            }
          />
          <div className="space-y-4 p-5">
            <Field label="Nome completo">
              <Input value={form.citizenName} onChange={(e) => setForm({ ...form, citizenName: e.target.value })} placeholder="Seu nome" />
            </Field>
            <Field label="CPF (opcional)" hint="Não é obrigatório. Se informado, é armazenado de forma segura (LGPD).">
              <Input value={form.citizenCpf} onChange={(e) => setForm({ ...form, citizenCpf: e.target.value })} placeholder="000.000.000-00" maxLength={14} />
            </Field>
            <Field label="WhatsApp" hint="Para o retorno da gestão (com DDD).">
              <Input value={form.citizenWhatsapp} onChange={(e) => setForm({ ...form, citizenWhatsapp: e.target.value })} placeholder="83999990000" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Bairro">
                <Input value={form.bairro} onChange={(e) => setForm({ ...form, bairro: e.target.value })} placeholder="Seu bairro" />
              </Field>
              <Field label="Zona">
                <Select
                  value={form.locationType}
                  onChange={(e) => setForm({ ...form, locationType: e.target.value as 'URBANA' | 'RURAL' })}
                >
                  <option value="URBANA">Urbana</option>
                  <option value="RURAL">Rural</option>
                </Select>
              </Field>
            </div>
            <Button className="w-full" onClick={() => setStep('details')} disabled={!form.citizenName.trim() || !form.bairro.trim() || form.citizenWhatsapp.replace(/\D/g, '').length < 10}>
              Continuar
            </Button>
          </div>
        </Card>
      )}

      {/* Passo 2: Detalhes */}
      {step === 'details' && state && (
        <Card>
          <CardHeader
            title="Avalie a gestão"
            subtitle={scope === 'ESTADO' ? `${state.name} (${state.code})` : municipality?.name}
            action={
              <button type="button" onClick={() => setStep('identity')} className="text-xs font-semibold text-primary-600 hover:underline">
                Voltar
              </button>
            }
          />
          <div className="space-y-5 p-5">
            <Field label="Secretaria (opcional)" hint="Selecione quando a avaliação é sobre um serviço específico.">
              <Select value={secretary} onChange={(e) => setSecretary(e.target.value)}>
                <option value="">Não se aplica</option>
                {secretaries.map((s) => (
                  <option key={s.id} value={s.id}>{s.emoji ? `${s.emoji} ` : ''}{s.name}</option>
                ))}
              </Select>
            </Field>

            <div>
              <div className="mb-1.5 block text-sm font-medium text-slate-700">Nota de 1 a 10</div>
              <div className="flex items-center justify-center py-2">
                <Speedometer percentage={form.rating * 10} value={form.rating ? String(form.rating) : '—'} sublabel="Selecione a nota abaixo" />
              </div>
              <div className="grid grid-cols-10 gap-1.5">
                {RATINGS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setForm({ ...form, rating: r })}
                    className={cn(
                      'rounded-lg border py-2 text-sm font-bold transition-colors',
                      form.rating === r
                        ? 'border-primary-600 bg-primary-600 text-white shadow'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-primary-300 hover:text-primary-700',
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <Field label="Tipo de manifestação">
              <div className="grid grid-cols-2 gap-2">
                {FEEDBACK_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setForm({ ...form, feedbackType: t })}
                    className={cn(
                      'rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors',
                      form.feedbackType === t
                        ? 'border-primary-600 bg-primary-50 text-primary-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-primary-200',
                    )}
                  >
                    {feedbackTypeLabel(t)}
                  </button>
                ))}
              </div>
            </Field>

            <Field label="Sua avaliação" hint="Conte o que motivou a nota (mín. 5 caracteres).">
              <Textarea value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} placeholder="Descreva sua experiência..." />
            </Field>

            {error && <Alert tone="error">{error}</Alert>}

            <Button loading={submitting} onClick={() => void handleSubmit()} className="w-full">
              Enviar avaliação
            </Button>
          </div>
        </Card>
      )}

      <div className="mt-6 flex items-center justify-center gap-1.5 text-xs text-slate-400">
        {['target', 'identity', 'details'].indexOf(step) >= 0 && <StepDot active={step === 'target'} />}
        <StepDot active={step === 'identity'} />
        <StepDot active={step === 'details'} />
      </div>
    </div>
  )
}

function StepDot({ active }: { active: boolean }) {
  return <span className={cn('h-2 w-2 rounded-full', active ? 'bg-primary-600' : 'bg-slate-300')} />
}
