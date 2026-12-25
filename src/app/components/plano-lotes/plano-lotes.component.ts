import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  Output,
  OnChanges,
  OnDestroy,
  OnInit,
  SimpleChanges,
  ViewChild,
  computed,
  effect,
  signal
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import type { PlanoCapa } from '../../config/planos.config';
import type { LoteProformaSeleccion } from '../../services/proforma-ui.service';
import { FormsModule } from '@angular/forms';

interface LotePoligono {
  id: string;
  programa?: string;
  manzana: string;
  lote: number;
  area: number;
  centro: [number, number];
  puntos?: string | [number, number][];
  coordenadas?: [number, number][];
}

interface PlanoJson {
  proyecto: string;
  viewBox: [number, number, number, number];
  lotes: LotePoligono[];
  parques?: unknown[];
}

type EstadoPlano = 'DISPONIBLE' | 'RESERVADO' | 'RESERVADO_JEFE' | 'VENDIDO' | 'SEPARADO';

export interface LoteEstado {
  id?: number;
  idEmpresa?: number;
  idProyecto?: number;
  programa?: string;
  programaNombre?: string;
  manzana: string;
  numero: string | number;
  estado?: EstadoPlano | string;
  ventaActiva?: boolean;
  /** Vendedor(es) asociado(s) responsable(s), separados por coma (solo plano interno). */
  vendedorAsociadoNombre?: string | null;
  areaM2?: number;
  precioM2?: number;
  precio?: number;
  inicial?: number;
  numCuotas?: number;
  saldo?: number;
}

interface Zona {
  id: string;
  loteId?: number;
  lote: LoteEstado;
  estado: string;
  color?: { fill: string; stroke: string };
  centro: [number, number];
  puntos: string;
}

const COLORES: Record<string, { fill: string; stroke: string }> = {
  VENDIDO: { fill: 'rgba(220,38,38,0.45)', stroke: '#b91c1c' },
  RESERVADO: { fill: 'rgba(249,115,22,0.50)', stroke: '#ea580c' },
  RESERVADO_JEFE: { fill: 'rgba(22,163,74,0.42)', stroke: '#15803d' }
};

const sinAcentos = (v: string) =>
  (v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const normManzana = (m: string) =>
  sinAcentos(String(m ?? ''))
    .toUpperCase()
    .replace(/^\s*(MANZANA|MZ|MZA|MZ\.|LOTE|LT)\s*[.\-_ ]*/, '')
    .trim();

export const normNumero = (n: string | number) => {
  const raw = String(n ?? '').trim().toUpperCase();
  if (!raw) return '';

  const compacto = raw.replace(/[^A-Z0-9]/g, '');
  const partes = compacto.match(/^0*(\d+)([A-Z].*)?$/);
  if (!partes) return compacto;

  const base = String(parseInt(partes[1], 10));
  const sufijo = (partes[2] || '').replace(/[^A-Z0-9]/g, '');
  return base + sufijo;
};

export const claveLote = (manzana: string, numero: string | number) =>
  `${normManzana(manzana)}-${normNumero(numero)}`;

export const claveLotePrograma = (
  programa: string,
  manzana: string,
  numero: string | number
) => `${(programa || '').trim().toUpperCase()}-${claveLote(manzana, numero)}`;

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

@Component({
  selector: 'app-plano-lotes',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './plano-lotes.component.html',
  styleUrl: './plano-lotes.component.scss'
})
export class PlanoLotesComponent implements OnInit, OnChanges, AfterViewInit, OnDestroy {
  @Input({ required: true }) svgUrl!: string;
  @Input() jsonUrl = 'planos/villa-familia.json';
  @Input() capas: PlanoCapa[] = [];
  @Input() nombrePrograma = '';
  @Input() modoPunto = false;
  @Input() interactivo = true;
  @Input() permitirInfoLote = true;
  @Input() editable = false;
  @Input() enlaceCompartir: string | null = null;
  @Input() permitirSeleccionProforma = false;
  @Output() solicitarEnlace = new EventEmitter<void>();
  @Output() nuevaProforma = new EventEmitter<LoteProformaSeleccion[]>();
  readonly seleccionadosProforma = signal<LoteProformaSeleccion[]>([]);

  readonly logoUrl =
    'https://res.cloudinary.com/kqee6exq/image/upload/w_700,c_limit,q_auto,f_png/v1797204401/file_00000000d010820ea9751c028eb0755f.png';
  private logoDataUrlCache: string | null | undefined;

  private readonly programaActual = signal('');
  private capaRequest = 0;
  private planKey = '';
  private iniciado = false;

  readonly capaActual = signal<PlanoCapa | null>(null);
  readonly svgActual = signal('');
  readonly svgAnterior = signal('');
  readonly capaTransicionando = signal(false);

  /** Prueba: SVG inline solo para Villa Familia y Prudencia 5. */
  readonly usarSvgInline = signal(false);
  readonly svgInline = signal<SafeHtml | null>(null);
  readonly svgInlineAnterior = signal<SafeHtml | null>(null);

  @Input()
  set programa(v: string | undefined) {
    this.programaActual.set((v || '').trim().toUpperCase());
  }

  @ViewChild('viewport') private viewport?: ElementRef<HTMLElement>;
  @ViewChild('canvas') private canvas?: ElementRef<HTMLElement>;
  @ViewChild('inicialInput') private inicialInput?: ElementRef<HTMLInputElement>;
  @ViewChild('letrasInput') private letrasInput?: ElementRef<HTMLInputElement>;

  private readonly _lotes = signal<LoteEstado[]>([]);

  @Input({ required: true })
  set lotes(v: LoteEstado[]) {
    this._lotes.set(v ?? []);
  }

  private readonly geo = signal(new Map<string, LotePoligono>());
  readonly vb = signal<[number, number, number, number] | null>(null);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly descargandoPdf = signal(false);
  readonly descargandoImagen = signal(false);
  readonly descargandoSvg = signal(false);

  readonly escala = signal(1);
  readonly rotado = signal(
    typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
  );
  readonly pan = signal({ x: 0, y: 0 });
  private readonly viewportSize = signal({ w: 0, h: 0 });

  readonly faltantes = computed(() => {
    const geo = this.geo();
    return this._lotes()
      .filter(l => !geo.has(this.claveDe(l.manzana, l.numero, l.programa)))
      .map(l => this.claveDe(l.manzana, l.numero, l.programa));
  });

  readonly conteosLeyenda = computed(() => {
    const vacio = () => ({ vendidos: 0, separados: 0, jefe: 0, libres: 0, total: 0 });
    const resultado = { vf: vacio(), pv: vacio(), vi: vacio(), vm: vacio() };

    for (const lote of this._lotes()) {
      const programa = (lote.programa || '').toUpperCase();
      if (programa !== 'VF' && programa !== 'PV' && programa !== 'VI' && programa !== 'VM') continue;

      const grupo = programa === 'VF'
        ? resultado.vf
        : programa === 'PV'
          ? resultado.pv
          : programa === 'VI' ? resultado.vi : resultado.vm;
      const estado = String(lote.estado || '').toUpperCase();
      if (lote.ventaActiva || estado === 'VENDIDO') {
        grupo.vendidos++;
      } else if (estado === 'RESERVADO_JEFE') {
        grupo.jefe++;
      } else if (estado === 'RESERVADO' || estado === 'SEPARADO') {
        grupo.separados++;
      } else {
        grupo.libres++;
      }
      grupo.total++;
    }
    return resultado;
  });

  readonly mostrarLeyenda = computed(() =>
    this.conteosLeyenda().vm.total > 0
    || this.conteosLeyenda().vi.total > 0
    || (this.conteosLeyenda().vf.total > 0 && this.conteosLeyenda().pv.total > 0));
  readonly zonas = computed<Zona[]>(() => {
    const geo = this.geo();
    const salida: Zona[] = [];

    for (const l of this._lotes()) {
      const raw = String(l.estado || '').toUpperCase();
      const estado = l.ventaActiva || raw === 'VENDIDO'
        ? 'VENDIDO'
        : raw === 'SEPARADO'
          ? 'RESERVADO'
          : raw;

      const g = geo.get(this.claveDe(l.manzana, l.numero, l.programa));
      if (!g) continue;

      const puntos = Array.isArray(g.puntos)
        ? g.puntos
        : (g.coordenadas ?? []);
      if (!puntos.length) continue;

      salida.push({
        id: g.id,
        loteId: l.id,
        lote: l,
        estado,
        color: COLORES[estado],
        centro: g.centro,
        puntos: puntos.map(p => p.join(',')).join(' ')
      });
    }

    return salida;
  });

  readonly loteInfo = signal<LoteEstado | null>(null);
  readonly infoPos = signal({ x: 0, y: 0 });
  editandoInicial = false;
  editandoLetras = false;
  valorInicial: number | string = 0;
  valorLetras: number | string = 0;
  omitirGuardadoBlur = false;
  guardandoFinanciamiento = false;
  errorFinanciamiento = '';

  readonly aspecto = computed(() => {
    const v = this.vb();
    return v && v[3] ? v[2] / v[3] : 935.3 / 1558.8;
  });

  readonly base = computed(() => {
    const { w, h } = this.viewportSize();
    const p = this.aspecto();
    if (!w || !h) return { w: 0, h: 0 };

    const bw = this.rotado()
      ? Math.min(h, w * p)
      : Math.min(w, h * p);

    return { w: bw, h: bw / p };
  });

  readonly contenido = computed(() => {
    const b = this.base();
    const s = this.escala();
    return { w: b.w * s, h: b.h * s };
  });

  private resizeObs?: ResizeObserver;
  private suprimirClick = false;
  private panPendiente = { x: 0, y: 0 };
  private ultimoPan = { x: 0, y: 0 };
  private rafPan: number | null = null;

  private zoomTemporal = 1;
  private zoomPendiente = 1;
  private rafZoom: number | null = null;
  private zoomTimer: number | null = null;

  private readonly punteros = new Map<number, { x: number; y: number }>();
  private arrastre?: {
    x: number;
    y: number;
    panX: number;
    panY: number;
    movido: boolean;
  };
  private pinch?: { distancia: number; escala: number };

  private readonly wheelHandler = (event: WheelEvent): void => {
    event.preventDefault();
    this.previewZoom(event.deltaY < 0 ? 1.15 : 1 / 1.15);
  };

  constructor(
    private http: HttpClient,
    private zone: NgZone,
    private cdr: ChangeDetectorRef,
    private sanitizer: DomSanitizer
  ) {
    effect(() => {
      if (this.cargando() || this.error()) return;
      const faltantes = this.faltantes();
      if (faltantes.length) {
        console.warn('[Plano] Lotes sin polígono:', faltantes);
      }
    });
  }

  ngOnInit(): void {
    this.cargarPlanDesdeInputs();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.iniciado) return;
    if (changes['svgUrl'] || changes['jsonUrl'] || changes['capas']) {
      this.cargarPlanDesdeInputs();
    }
  }

  private cargarPlanDesdeInputs(): void {
    const capas = this.capas ?? [];
    const inicial = capas[0] ?? null;
    const svg = inicial?.svg || this.svgUrl;
    const json = inicial?.json || this.jsonUrl;
    const key = `${svg}|${json}|${capas.map(c => `${c.id}:${c.svg}:${c.json}`).join('|')}`;
    if (key === this.planKey) return;

    this.planKey = key;
    this.iniciado = true;
    this.cerrarInfo();
    this.capaActual.set(inicial);
    this.svgActual.set(svg);
    this.svgAnterior.set('');
    this.capaTransicionando.set(false);

    const inline = this.esPlanoInlineHabilitado(svg);
    this.usarSvgInline.set(inline);
    this.svgInline.set(null);
    this.svgInlineAnterior.set(null);
    if (inline) {
      const keyActual = key;
      void this.cargarSvgInline(svg).then((html) => {
        if (this.planKey !== keyActual || !html) return;
        this.svgInline.set(html);
      });
    }

    if (this.canvas) this.resetZoom();
    this.cargarGeometria(json);
  }

  /**
   * Solo se habilita para Villa Familia y Prudencia 5 (planos compartidos
   * con capas Vistas/Clásico). Se puede desactivar fácilmente cambiando
   * este método si la prueba no convence.
   */
  private esPlanoInlineHabilitado(svgUrl: string): boolean {
    const programa = this.programaActual();
    const urls = [svgUrl, ...(this.capas ?? []).map(c => c.svg)]
      .filter(Boolean).join(' ').toLowerCase();
    return programa === 'VF'
      || (programa === 'PV' && (this.capas?.length ?? 0) > 1)
      || urls.includes('planoprudvyvf3d')
      || urls.includes('planovfypv');
  }

  private async cargarSvgInline(url: string): Promise<SafeHtml | null> {
    try {
      const texto = await this.cargarSvgTexto(url);
      const doc = new DOMParser().parseFromString(texto, 'image/svg+xml');
      if (doc.querySelector('parsererror')) return null;
      const root = doc.documentElement;
      if (!root || root.nodeName.toLowerCase() !== 'svg') return null;
      root.querySelectorAll('script').forEach(el => el.remove());
      return this.sanitizer.bypassSecurityTrustHtml(
        new XMLSerializer().serializeToString(root)
      );
    } catch (e) {
      console.warn('[Plano] No se pudo renderizar SVG inline, se usará <img>:', e);
      return null;
    }
  }

  cambiarCapa(capa: PlanoCapa): void {
    if (this.capaActual()?.id === capa.id) return;
    this.cerrarInfo();

    const peticion = ++this.capaRequest;

    if (this.usarSvgInline()) {
      this.http.get<PlanoJson>(capa.json).subscribe({
        next: (j) => {
          if (peticion !== this.capaRequest) return;
          if (!j.viewBox || j.viewBox.length !== 4) {
            this.error.set('El JSON del plano no tiene un viewBox válido.');
            return;
          }
          void this.cargarSvgInline(capa.svg).then((html) => {
            if (peticion !== this.capaRequest) return;
            if (!html) {
              this.error.set('No se pudo cargar el plano.');
              return;
            }
            const anterior = this.svgInline();
            this.resetZoom();
            this.svgInlineAnterior.set(anterior);
            this.capaActual.set(capa);
            this.svgActual.set(capa.svg);
            this.svgInline.set(html);
            this.svgAnterior.set('');
            this.vb.set(j.viewBox);
            this.geo.set(
              new Map(j.lotes.map(x => [
                x.programa
                  ? claveLotePrograma(x.programa, x.manzana, x.lote)
                  : claveLote(x.manzana, x.lote),
                x
              ]))
            );
            this.capaTransicionando.set(true);
            setTimeout(() => {
              if (peticion !== this.capaRequest) return;
              this.capaTransicionando.set(false);
              this.svgInlineAnterior.set(null);
            }, 340);
          });
        },
        error: (e) => {
          if (peticion !== this.capaRequest) return;
          console.error(e);
          this.error.set('No se pudo cargar la geometría del plano.');
        }
      });
      return;
    }

    const svgAnterior = this.svgActual();
    const imagen = new Image();
    const imagenLista = new Promise<boolean>((resolve) => {
      imagen.onload = () => resolve(true);
      imagen.onerror = () => resolve(false);
      imagen.src = capa.svg;
    });

    this.http.get<PlanoJson>(capa.json).subscribe({
      next: (j) => {
        if (peticion !== this.capaRequest) return;
        if (!j.viewBox || j.viewBox.length !== 4) {
          this.error.set('El JSON del plano no tiene un viewBox válido.');
          return;
        }

        void imagenLista.then(() => {
          if (peticion !== this.capaRequest) return;
          this.resetZoom();
          this.svgAnterior.set(svgAnterior);
          this.capaActual.set(capa);
          this.svgActual.set(capa.svg);
          this.vb.set(j.viewBox);
          this.geo.set(
            new Map(j.lotes.map(x => [
              x.programa
                ? claveLotePrograma(x.programa, x.manzana, x.lote)
                : claveLote(x.manzana, x.lote),
              x
            ]))
          );
          this.capaTransicionando.set(true);
          setTimeout(() => {
            if (peticion !== this.capaRequest) return;
            this.capaTransicionando.set(false);
            this.svgAnterior.set('');
          }, 340);
        });
      },
      error: (e) => {
        if (peticion !== this.capaRequest) return;
        console.error(e);
        this.error.set('No se pudo cargar la geometría del plano.');
      }
    });
  }

  private cargarGeometria(jsonUrl: string): void {
    const peticion = ++this.capaRequest;
    this.cargando.set(true);
    this.error.set(null);
    this.geo.set(new Map());
    this.vb.set(null);

    this.http.get<PlanoJson>(jsonUrl).subscribe({
      next: (j) => {
        if (peticion !== this.capaRequest) return;
        if (!j.viewBox || j.viewBox.length !== 4) {
          this.error.set('El JSON del plano no tiene un viewBox válido.');
          this.cargando.set(false);
          return;
        }

        this.vb.set(j.viewBox);
        this.geo.set(
          new Map(j.lotes.map(x => [
            x.programa
              ? claveLotePrograma(x.programa, x.manzana, x.lote)
              : claveLote(x.manzana, x.lote),
            x
          ]))
        );
        this.cargando.set(false);
      },
      error: (e) => {
        if (peticion !== this.capaRequest) return;
        console.error(e);
        this.error.set('No se pudo cargar la geometría del plano.');
        this.cargando.set(false);
      }
    });
  }

  ngAfterViewInit(): void {
    const el = this.viewport?.nativeElement;
    if (!el) return;

    const canvas = this.canvas?.nativeElement;
    if (canvas) {
      canvas.style.setProperty('--rot', this.rotado() ? '90deg' : '0deg');
      canvas.style.setProperty('--pan-x', '0px');
      canvas.style.setProperty('--pan-y', '0px');
      canvas.style.setProperty('--zoom-preview', '1');
    }

    this.viewportSize.set({ w: el.clientWidth, h: el.clientHeight });

    this.resizeObs = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      this.zone.run(() => {
        this.viewportSize.set({ w: rect.width, h: rect.height });
        const p = this.limitarPan(this.pan().x, this.pan().y);
        this.pan.set(p);
        this.ultimoPan = p;
        this.panDom(p.x, p.y);
      });
    });
    this.resizeObs.observe(el);

    this.zone.runOutsideAngular(() => {
      el.addEventListener('pointerdown', this.onPointerDown);
      el.addEventListener('pointermove', this.onPointerMove);
      el.addEventListener('pointerup', this.onPointerUp);
      el.addEventListener('pointercancel', this.onPointerUp);
      el.addEventListener('wheel', this.wheelHandler, { passive: false });
    });
  }

  ngOnDestroy(): void {
    this.resizeObs?.disconnect();

    if (this.rafPan !== null) {
      cancelAnimationFrame(this.rafPan);
      this.rafPan = null;
    }

    if (this.rafZoom !== null) {
      cancelAnimationFrame(this.rafZoom);
      this.rafZoom = null;
    }

    if (this.zoomTimer !== null) {
      clearTimeout(this.zoomTimer);
      this.zoomTimer = null;
    }

    const el = this.viewport?.nativeElement;
    if (el) {
      el.removeEventListener('pointerdown', this.onPointerDown);
      el.removeEventListener('pointermove', this.onPointerMove);
      el.removeEventListener('pointerup', this.onPointerUp);
      el.removeEventListener('pointercancel', this.onPointerUp);
      el.removeEventListener('wheel', this.wheelHandler);
    }
  }

  zoomIn(): void {
    this.aplicarZoom(1.25);
  }

  zoomOut(): void {
    this.aplicarZoom(1 / 1.25);
  }

  resetZoom(): void {
    this.zoomTemporal = 1;
    this.zoomPendiente = 1;
    this.zoomDom(1);
    this.zone.run(() => {
      this.escala.set(1);
      this.pan.set({ x: 0, y: 0 });
      this.ultimoPan = { x: 0, y: 0 };
      this.panDom(0, 0);
    });
  }

  rotar(): void {
    this.zoomTemporal = 1;
    this.zoomPendiente = 1;
    this.zoomDom(1);
    this.rotado.update(v => !v);
    this.escala.set(1);
    this.pan.set({ x: 0, y: 0 });
    this.ultimoPan = { x: 0, y: 0 };

    const canvas = this.canvas?.nativeElement;
    canvas?.style.setProperty('--rot', this.rotado() ? '90deg' : '0deg');
    this.panDom(0, 0);
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    if (this.zoomTemporal !== 1 || this.zoomTimer !== null) {
      this.commitZoomPreview();
    }

    this.suprimirClick = false;
    this.ultimoPan = { x: this.pan().x, y: this.pan().y };
    this.punteros.set(event.pointerId, { x: event.clientX, y: event.clientY });

    const sobreLote = (event.target as Element | null)?.closest('polygon,circle');
    if (!sobreLote) {
      try {
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      } catch {
        // El navegador puede no soportar captura en este contexto.
      }
    }

    if (this.punteros.size === 1) {
      this.arrastre = {
        x: event.clientX,
        y: event.clientY,
        panX: this.pan().x,
        panY: this.pan().y,
        movido: false
      };
    } else if (this.punteros.size === 2) {
      const [a, b] = [...this.punteros.values()];
      this.pinch = {
        distancia: Math.hypot(a.x - b.x, a.y - b.y),
        escala: this.escala()
      };
      this.arrastre = undefined;
      this.suprimirClick = true;
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.punteros.has(event.pointerId)) return;
    this.punteros.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (this.pinch && this.punteros.size >= 2) {
      const [a, b] = [...this.punteros.values()];
      const distancia = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch.distancia > 0) {
        const total = clamp(
          this.pinch.escala * (distancia / this.pinch.distancia),
          1,
          5
        );
        this.zoomTemporal = total / this.escala();
        this.zoomDom(this.zoomTemporal);
      }
      this.suprimirClick = true;
      return;
    }

    if (!this.arrastre || this.punteros.size !== 1) return;

    const dx = event.clientX - this.arrastre.x;
    const dy = event.clientY - this.arrastre.y;

    if (!this.arrastre.movido && Math.hypot(dx, dy) > 4) {
      this.arrastre.movido = true;
      this.suprimirClick = true;
    }

    if (this.arrastre.movido) {
      const p = this.limitarPan(
        this.arrastre.panX + dx,
        this.arrastre.panY + dy
      );
      this.ultimoPan = p;
      this.panDom(p.x, p.y);
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const movido = this.arrastre?.movido ?? false;
    const eraPinch = !!this.pinch;
    const final = { ...this.ultimoPan };

    this.punteros.delete(event.pointerId);

    if (this.punteros.size < 2) this.pinch = undefined;

    if (eraPinch && this.punteros.size < 2) {
      this.commitZoomPreview();
    }

    if (this.punteros.size === 1) {
      const [p] = [...this.punteros.values()];
      this.arrastre = {
        x: p.x,
        y: p.y,
        panX: this.pan().x,
        panY: this.pan().y,
        movido: false
      };
    } else if (this.punteros.size === 0) {
      this.arrastre = undefined;
    }

    if (movido) {
      this.zone.run(() => {
        this.pan.set(final);
        this.panDom(final.x, final.y);
      });
    }
  };

  seleccionar(event: Event, id: string, loteId?: number): void {
    if (!this.permitirInfoLote) {
      this.suprimirClick = false;
      return;
    }
    if (this.suprimirClick) {
      this.suprimirClick = false;
      return;
    }

    const zona = this.zonas().find(z =>
      z.id === id || (loteId != null && z.loteId === loteId));

    if (!zona || !this.estaDisponible(zona)) {
      this.cerrarInfo();
      return;
    }

    this.mostrarInfo(zona, event);
  }

  cerrarInfo(): void {
    this.loteInfo.set(null);
    this.cancelarEdicion();
  }

  editarInicial(lote: LoteEstado): void {
    if (!this.editable) return;
    const actual = this.loteInfo() ?? lote;
    this.editandoInicial = true;
    this.editandoLetras = false;
    this.valorInicial = Number(actual.inicial ?? 0);
    this.valorLetras = Number(actual.numCuotas ?? 0);
    this.errorFinanciamiento = '';
    this.cdr.detectChanges();
    this.enfocarAlFinal(this.inicialInput);
  }

  editarLetras(lote: LoteEstado): void {
    if (!this.editable) return;
    const actual = this.loteInfo() ?? lote;
    this.editandoLetras = true;
    this.editandoInicial = false;
    this.valorInicial = Number(actual.inicial ?? 0);
    this.valorLetras = Number(actual.numCuotas ?? 0);
    this.errorFinanciamiento = '';
    this.cdr.detectChanges();
    this.enfocarAlFinal(this.letrasInput);
  }

  cancelarEdicion(): void {
    this.editandoInicial = false;
    this.editandoLetras = false;
    this.guardandoFinanciamiento = false;
    this.errorFinanciamiento = '';
    this.omitirGuardadoBlur = false;
  }

  /** Al salir del campo (tocar otra parte) se guarda automáticamente. */
  onEdicionBlur(lote: LoteEstado): void {
    if (this.omitirGuardadoBlur) {
      this.omitirGuardadoBlur = false;
      return;
    }
    if (!this.editandoInicial && !this.editandoLetras) return;
    this.guardarFinanciamiento(lote);
  }

  guardarFinanciamiento(lote: LoteEstado): void {
    if (!this.editable || this.guardandoFinanciamiento) return;
    if (!this.editandoInicial && !this.editandoLetras) return;

    const base = this.loteInfo() ?? lote;
    const editandoInicial = this.editandoInicial;
    const editandoLetras = this.editandoLetras;
    let inicial = this.aNumero(this.valorInicial);
    let letras = this.aNumero(this.valorLetras);

    if (editandoInicial && (!Number.isFinite(inicial) || inicial < 0)) {
      this.errorFinanciamiento = 'Ingrese una inicial válida';
      return;
    }
    if (editandoLetras
        && (!Number.isInteger(letras) || letras < 1 || letras > 170)) {
      this.errorFinanciamiento = 'La cantidad de letras debe estar entre 1 y 170';
      return;
    }

    // El campo que no se está editando conserva su valor actual.
    if (!editandoInicial) inicial = Number(base.inicial ?? 0);
    if (!editandoLetras) letras = Number(base.numCuotas ?? 0);

    if (base.precio != null && inicial > Number(base.precio)) {
      this.errorFinanciamiento = 'La inicial no puede superar el costo total';
      return;
    }

    const saldo = Math.max(0, Number(base.precio ?? 0) - inicial);
    const nuevo: LoteEstado = {
      ...base,
      inicial,
      numCuotas: letras,
      saldo
    };
    this.loteInfo.set(nuevo);
    this.actualizarSeleccionProforma(nuevo);
    this.guardandoFinanciamiento = false;
    this.cancelarEdicion();
  }

  private aNumero(valor: number | string | null | undefined): number {
    return Number(String(valor ?? '').replace(',', '.'));
  }

  private enfocarAlFinal(ref?: ElementRef<HTMLInputElement>): void {
    const el = ref?.nativeElement;
    if (!el) return;
    el.focus();
    const fin = el.value.length;
    try {
      el.setSelectionRange(fin, fin);
    } catch {
      // Algunos navegadores no permiten setSelectionRange en ciertos tipos.
    }
  }
  formatearMonto(valor?: number | null, sinDecimales = false): string {
    if (valor == null || !Number.isFinite(Number(valor))) return '—';
    return '$ ' + new Intl.NumberFormat('en-US', {
      minimumFractionDigits: sinDecimales ? 0 : 2,
      maximumFractionDigits: sinDecimales ? 0 : 2
    }).format(Number(valor));
  }

  formatearArea(valor?: number | null): string {
    if (valor == null || !Number.isFinite(Number(valor))) return '—';
    return new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(Number(valor)) + ' m²';
  }

  cuotaLetra(lote: LoteEstado): number | null {
    const n = Number(lote.numCuotas ?? 0);
    const saldo = Math.max(
      0,
      Number(lote.precio ?? 0) - Number(lote.inicial ?? 0)
    );
    if (n <= 0 || saldo <= 0) return null;
    return Math.floor(saldo / n);
  }

  /** Tamaño de la inicial del vendedor, proporcional al viewBox del plano. */
  readonly tamanoInicial = computed(() => {
    const v = this.vb();
    const alto = v ? v[3] : 1000;
    // En el plano de vistas el viewBox es más pequeño: el mínimo anterior (8)
    // hacía que el círculo del vendedor tocara las áreas verdes.
    return Math.max(3.5, Math.min(11, alto * 0.007));
  });

  readonly radioInicial = computed(() => this.tamanoInicial() * 0.95);

  private inicialesVendedor(lote: LoteEstado): string[] {
    const nombre = (lote.vendedorAsociadoNombre || '').trim();
    if (!nombre) return [];
    return nombre
      .split(',')
      .map(n => n.trim())
      .filter(Boolean)
      .map(n => n.charAt(0).toUpperCase());
  }

  inicialVendedor(lote: LoteEstado): string {
    return this.inicialesVendedor(lote).join('');
  }

  /** Si hay dos vendedores, reduce la letra para que quepan ambas iniciales. */
  tamanoTextoInicial(lote: LoteEstado): number {
    return this.inicialesVendedor(lote).length > 1
      ? this.tamanoInicial() * 0.62
      : this.tamanoInicial();
  }

  /** Color por vendedor: Jeny (J) rosa, Ivan (I) verde; dos vendedores: índigo. */
  colorVendedor(lote: LoteEstado): string {
    const iniciales = this.inicialesVendedor(lote);
    if (iniciales.length > 1) return '#4338ca';
    const nombre = (lote.vendedorAsociadoNombre || '').trim().toUpperCase();
    if (nombre.startsWith('J')) return '#ec4899';
    if (nombre.startsWith('I')) return '#16a34a';
    const paleta = ['#2563eb', '#d97706', '#7c3aed', '#0891b2', '#dc2626'];
    let hash = 0;
    for (let i = 0; i < nombre.length; i++) {
      hash = (hash * 31 + nombre.charCodeAt(i)) >>> 0;
    }
    return paleta[hash % paleta.length];
  }

  /** Genera un PDF vectorial del plano con los lotes separados/vendidos. */
  async descargarPdf(): Promise<void> {
    if (this.descargandoPdf()) return;
    const v = this.vb();
    if (!v) return;

    this.descargandoPdf.set(true);
    let holder: HTMLDivElement | null = null;

    try {
      const { bg, anchoVb, altoVb } = await this.prepararSvgConEstados();

      holder = document.createElement('div');
      holder.className = 'plano-pdf-holder';
      holder.style.position = 'fixed';
      holder.style.left = '-100000px';
      holder.style.top = '0';
      holder.style.width = `${anchoVb}px`;
      holder.style.height = `${altoVb}px`;
      holder.style.overflow = 'hidden';
      document.body.appendChild(holder);
      holder.appendChild(bg);

      const { jsPDF } = await import('jspdf');
      const { svg2pdf } = await import('svg2pdf.js');

      // A4 estándar: ayuda a que WhatsApp/Android genere la miniatura.
      const anchoPt = 595.28;
      const altoPt = 841.89;
      const escala = Math.min(anchoPt / anchoVb, altoPt / altoVb);
      const dibujoAncho = anchoVb * escala;
      const dibujoAlto = altoVb * escala;
      const x = (anchoPt - dibujoAncho) / 2;
      const y = (altoPt - dibujoAlto) / 2;

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'pt',
        format: 'a4',
        compress: true
      });
      pdf.setProperties({
        title: 'Plano de lotes',
        subject: 'Plano de lotes',
        author: 'Closure',
        creator: 'Closure'
      });
      await svg2pdf(bg, pdf, {
        x, y, width: dibujoAncho, height: dibujoAlto
      });

      const nombre = (this.nombrePrograma || this.programaActual() || 'plano')
        .replace(/[^\w\-áéíóúñ ]/gi, '')
        .trim()
        .replace(/\s+/g, '-');
      const archivo = `Plano-${nombre || 'lotes'}.pdf`;
      const blob = pdf.output('blob') as Blob;

      // En móvil se abre directamente la hoja de compartir (WhatsApp, etc.).
      // En escritorio o navegadores sin Web Share se mantiene la descarga.
      if (typeof navigator.share === 'function') {
        try {
          const file = new File([blob], archivo, { type: 'application/pdf' });
          const puedeCompartir = (navigator as any).canShare;
          if (!puedeCompartir || puedeCompartir.call(navigator, { files: [file] })) {
            await navigator.share({
              files: [file],
              title: archivo,
              text: 'Plano de lotes'
            });
            return;
          }
        } catch (e) {
          if ((e as any)?.name === 'AbortError') {
            return;
          }
          // Si el compartir falla, se intenta la descarga normal.
        }
      }

      // Respaldo: descarga directa.
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = archivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      console.error('No se pudo generar el PDF del plano', e);
      alert('No se pudo generar el PDF del plano. Intente nuevamente.');
    } finally {
      holder?.remove();
      this.descargandoPdf.set(false);
    }
  }

  private async prepararSvgConEstados(resaltar?: Set<number>): Promise<{
    bg: SVGSVGElement; anchoVb: number; altoVb: number;
  }> {
    const v = this.vb();
    if (!v) throw new Error('Plano sin viewBox');

    const svgText = await this.cargarSvgTexto(this.svgActual() || this.svgUrl);
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const bg = doc.documentElement as unknown as SVGSVGElement;
    if (!bg || bg.nodeName.toLowerCase() !== 'svg') {
      throw new Error('SVG inválido');
    }

    const NS = 'http://www.w3.org/2000/svg';
    const anchoVb = v[2] || 1162.3;
    const altoVb = v[3] || 1559.1;
    bg.setAttribute('viewBox', v.join(' '));
    bg.setAttribute('width', String(anchoVb));
    bg.setAttribute('height', String(altoVb));

    const capa = doc.createElementNS(NS, 'g');
    for (const z of this.zonas()) {
      const resaltado = resaltar != null && z.loteId != null && resaltar.has(z.loteId);
      const color = resaltado
        ? { fill: 'rgba(37,99,235,0.55)', stroke: '#2563eb' }
        : z.color;
      if (!color) continue;

      const poly = doc.createElementNS(NS, 'polygon');
      poly.setAttribute('points', z.puntos);
      poly.setAttribute('fill', color.fill);
      poly.setAttribute('stroke', color.stroke);
      poly.setAttribute('stroke-width', resaltado ? '4' : '1.5');
      capa.appendChild(poly);

      // En la imagen para el cliente (proforma) no se muestran iniciales internas.
      const inicial = resaltar == null ? this.inicialVendedor(z.lote) : null;
      if (inicial) {
        const circle = doc.createElementNS(NS, 'circle');
        circle.setAttribute('cx', String(z.centro[0]));
        circle.setAttribute('cy', String(z.centro[1]));
        circle.setAttribute('r', String(this.radioInicial()));
        circle.setAttribute('fill', '#ffffff');
        circle.setAttribute('fill-opacity', '0.5');
        circle.setAttribute('stroke', this.colorVendedor(z.lote));
        circle.setAttribute('stroke-width', '1.2');
        capa.appendChild(circle);

        const text = doc.createElementNS(NS, 'text');
        text.setAttribute('x', String(z.centro[0]));
        text.setAttribute('y', String(z.centro[1]));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('dominant-baseline', 'central');
        text.setAttribute('fill', this.colorVendedor(z.lote));
        text.setAttribute('font-size', String(this.tamanoTextoInicial(z.lote)));
        text.setAttribute('font-weight', '800');
        text.setAttribute('font-family', 'Arial, sans-serif');
        text.textContent = inicial;
        capa.appendChild(text);
      }
    }
    bg.appendChild(capa);
    this.agregarLeyendaSvg(doc, bg, v);
    await this.agregarLogoSvg(doc, bg, v);

    return { bg, anchoVb, altoVb };
  }

  private async agregarLogoSvg(doc: Document, bg: SVGSVGElement,
                               v: [number, number, number, number]): Promise<void> {
    const dataUrl = await this.logoDataUrl();
    if (!dataUrl) return;

    try {
      const logo = await this.cargarImagen(dataUrl);
      const maxW = Math.min(v[2] * 0.24, 220);
      const maxH = Math.min(v[3] * 0.07, 82);
      const ratio = logo.naturalWidth / logo.naturalHeight;
      let ancho = maxW;
      let alto = ancho / ratio;
      if (alto > maxH) {
        alto = maxH;
        ancho = alto * ratio;
      }

      const image = doc.createElementNS('http://www.w3.org/2000/svg', 'image');
      image.setAttribute('href', dataUrl);
      image.setAttribute('x', String(v[0] + (v[2] - ancho) / 2));
      image.setAttribute('y', String(v[1] + 16));
      image.setAttribute('width', String(ancho));
      image.setAttribute('height', String(alto));
      image.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      bg.appendChild(image);
    } catch {
      // El plano debe generarse aunque el logo no esté disponible.
    }
  }

  private async logoDataUrl(): Promise<string | null> {
    if (this.logoDataUrlCache !== undefined) {
      return this.logoDataUrlCache;
    }
    try {
      const response = await fetch(this.logoUrl, { mode: 'cors', cache: 'force-cache' });
      if (!response.ok) throw new Error('No se pudo cargar el logo');
      const blob = await response.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      this.logoDataUrlCache = dataUrl || null;
      return this.logoDataUrlCache;
    } catch {
      this.logoDataUrlCache = null;
      return null;
    }
  }

  private cargarImagen(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('No se pudo cargar el logo'));
      image.src = src;
    });
  }

  private agregarLeyendaSvg(doc: Document, bg: SVGSVGElement,
                            v: [number, number, number, number]): void {
    if (!this.mostrarLeyenda()) return;

    const NS = 'http://www.w3.org/2000/svg';
    const margen = 24;
    const ancho = Math.min(285, Math.max(220, v[2] * 0.27));
    const alto = 122;
    const c = this.conteosLeyenda();

    const dibujar = (x: number, y: number, titulo: string,
                     datos: { vendidos: number; separados: number; jefe: number; libres: number },
                     borde: string) => {
      const g = doc.createElementNS(NS, 'g');
      g.setAttribute('font-family', 'Arial, sans-serif');
      const fondo = doc.createElementNS(NS, 'rect');
      fondo.setAttribute('x', String(x));
      fondo.setAttribute('y', String(y));
      fondo.setAttribute('width', String(ancho));
      fondo.setAttribute('height', String(alto));
      fondo.setAttribute('rx', '9');
      fondo.setAttribute('fill', '#ffffff');
      fondo.setAttribute('fill-opacity', '0.94');
      fondo.setAttribute('stroke', borde);
      fondo.setAttribute('stroke-width', '1');
      g.appendChild(fondo);

      const tituloNodo = doc.createElementNS(NS, 'text');
      tituloNodo.setAttribute('x', String(x + 14));
      tituloNodo.setAttribute('y', String(y + 25));
      tituloNodo.setAttribute('font-size', '14');
      tituloNodo.setAttribute('font-weight', '700');
      tituloNodo.setAttribute('fill', '#172033');
      tituloNodo.textContent = titulo;
      g.appendChild(tituloNodo);

      const filas: Array<{
        label: string; value: number; color: string; hollow?: boolean;
      }> = [
        { label: 'Vendidos', value: datos.vendidos, color: '#dc2626' },
        { label: 'Separados', value: datos.separados, color: '#f97316' },
        ...(datos.jefe > 0
          ? [{ label: 'Jefe', value: datos.jefe, color: '#16a34a' }]
          : []),
        { label: 'Disponibles', value: datos.libres, color: '#16a34a', hollow: true }
      ];
      filas.forEach((fila, i) => {
        const yy = y + 51 + i * 18;
        const punto = doc.createElementNS(NS, 'circle');
        punto.setAttribute('cx', String(x + 17));
        punto.setAttribute('cy', String(yy));
        punto.setAttribute('r', '4');
        punto.setAttribute('fill', fila.hollow ? '#ffffff' : fila.color);
        if (fila.hollow) {
          punto.setAttribute('stroke', fila.color);
          punto.setAttribute('stroke-width', '0.8');
        }
        g.appendChild(punto);

        const label = doc.createElementNS(NS, 'text');
        label.setAttribute('x', String(x + 27));
        label.setAttribute('y', String(yy + 4));
        label.setAttribute('font-size', '11');
        label.setAttribute('fill', '#475569');
        label.textContent = fila.label;
        g.appendChild(label);

        const valor = doc.createElementNS(NS, 'text');
        valor.setAttribute('x', String(x + ancho - 14));
        valor.setAttribute('y', String(yy + 4));
        valor.setAttribute('text-anchor', 'end');
        valor.setAttribute('font-size', '11');
        valor.setAttribute('font-weight', '700');
        valor.setAttribute('fill', '#172033');
        valor.textContent = String(fila.value);
        g.appendChild(valor);
      });
      bg.appendChild(g);
    };

    if (c.vm.total > 0) {
      dibujar(v[0] + margen, v[1] + margen,
        'Villas de la Molina', c.vm, '#fde68a');
    } else if (c.vi.total > 0) {
      dibujar(v[0] + margen, v[1] + margen,
        'Viña Imperial', c.vi, '#bbf7d0');
    } else {
      dibujar(v[0] + margen, v[1] + margen,
        'Villa Familia', c.vf, '#c7d2fe');
      dibujar(v[0] + v[2] - ancho - margen,
        v[1] + v[3] - alto - margen, 'Prudencia V', c.pv, '#fbcfe8');
    }
  }

  /** Imagen PNG (data URL) del plano resaltando en azul los lotes cotizados. */
  async generarImagenProforma(lotes: LoteProformaSeleccion[]): Promise<string | null> {
    const ids = new Set<number>();
    for (const l of lotes) {
      if (l.idLote != null) ids.add(l.idLote);
    }
    if (!ids.size) return null;
    const { bg, anchoVb, altoVb } = await this.prepararSvgConEstados(ids);
    return await this.imagenDataUrl(bg, anchoVb, altoVb);
  }

  private async imagenDataUrl(bg: SVGSVGElement, anchoVb: number,
                              altoVb: number): Promise<string> {
    // Rasterizar el SVG directamente al tamaño final evita que se pixelee.
    const maxSize = 3000;
    const escala = Math.min(4, maxSize / Math.max(anchoVb, altoVb));
    const targetW = Math.round(anchoVb * escala);
    const targetH = Math.round(altoVb * escala);
    bg.setAttribute('width', String(targetW));
    bg.setAttribute('height', String(targetH));

    const svg = new XMLSerializer().serializeToString(bg);
    const svgUrl = URL.createObjectURL(
      new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const image = new Image();
    try {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('No se pudo generar la imagen'));
        image.src = svgUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo crear el lienzo');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, targetW, targetH);
      return canvas.toDataURL('image/png');
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  }

  /** Genera una imagen PNG de alta resolución para compartir por WhatsApp. */
  async descargarImagenHd(): Promise<void> {
    if (this.descargandoImagen()) return;
    this.descargandoImagen.set(true);

    try {
      const { bg, anchoVb, altoVb } = await this.prepararSvgConEstados();
      const maxSize = 4096;
      const escala = Math.min(4, maxSize / Math.max(anchoVb, altoVb));
      const targetW = Math.round(anchoVb * escala);
      const targetH = Math.round(altoVb * escala);
      bg.setAttribute('width', String(targetW));
      bg.setAttribute('height', String(targetH));

      const svg = new XMLSerializer().serializeToString(bg);
      const svgUrl = URL.createObjectURL(
        new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      const image = new Image();

      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('No se pudo generar la imagen'));
        image.src = svgUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo crear el lienzo');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, targetW, targetH);
      URL.revokeObjectURL(svgUrl);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => b ? resolve(b) : reject(new Error('PNG vacío')),
          'image/png', 1);
      });

      const nombre = (this.nombrePrograma || this.programaActual() || 'plano')
        .replace(/[^\w\-áéíóúñ ]/gi, '')
        .trim()
        .replace(/\s+/g, '-');
      const archivo = `Plano-${nombre || 'lotes'}-HD.png`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = archivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      console.error('No se pudo generar la imagen del plano', e);
      alert('No se pudo generar la imagen del plano. Intente nuevamente.');
    } finally {
      this.descargandoImagen.set(false);
    }
  }
  /** Comparte el enlace público del plano (se abre en el navegador, con zoom vectorial). */
  async compartirEnlace(): Promise<void> {
    if (!this.enlaceCompartir) {
      this.solicitarEnlace.emit();
      return;
    }

    const url = this.enlaceCompartir;
    const nombre = this.nombrePrograma || this.programaActual() || 'proyecto';
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Closure | Plano Actualizado',
          text: `Plano Actualizado del ${nombre}:`,
          url
        });
        return;
      } catch (e) {
        if ((e as any)?.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      alert('Enlace del plano copiado al portapapeles.');
    } catch {
      window.prompt('Copia el enlace del plano:', url);
    }
  }
  /** Comparte el plano como SVG vectorial: no pierde calidad al hacer zoom. */
  async compartirSvg(): Promise<void> {
    if (this.descargandoSvg()) return;
    this.descargandoSvg.set(true);

    try {
      const { bg } = await this.prepararSvgConEstados();
      const svg = new XMLSerializer().serializeToString(bg);
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const nombre = (this.nombrePrograma || this.programaActual() || 'plano')
        .replace(/[^\w\-áéíóúñ ]/gi, '')
        .trim()
        .replace(/\s+/g, '-');
      const archivo = `Plano-${nombre || 'lotes'}.svg`;
      const file = new File([blob], archivo, { type: 'image/svg+xml' });

      if (typeof navigator.share === 'function') {
        const puedeCompartir = (navigator as any).canShare;
        if (!puedeCompartir || puedeCompartir.call(navigator, { files: [file] })) {
          try {
            await navigator.share({
              files: [file],
              title: archivo,
              text: 'Plano de lotes'
            });
            return;
          } catch (e) {
            if ((e as any)?.name === 'AbortError') return;
          }
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = archivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      console.error('No se pudo generar el SVG del plano', e);
      alert('No se pudo generar el plano vectorial. Intente nuevamente.');
    } finally {
      this.descargandoSvg.set(false);
    }
  }
  private async cargarSvgTexto(url: string): Promise<string> {
    const resp = await fetch(url, { mode: 'cors' });
    if (!resp.ok) throw new Error('No se pudo cargar el plano');
    return resp.text();
  }

  estaSeleccionado(lote: LoteEstado): boolean {
    return lote.id != null
      && this.seleccionadosProforma().some(x => x.idLote === lote.id);
  }

  seleccionarParaProforma(lote: LoteEstado): void {
    if (!lote.id) return;
    if (this.estaSeleccionado(lote)) {
      this.seleccionadosProforma.update(lista =>
        lista.filter(x => x.idLote !== lote.id));
      return;
    }
    const actual = this.loteInfo();
    const base = actual && actual.id === lote.id ? actual : lote;
    const item: LoteProformaSeleccion = {
      idLote: base.id!,
      idEmpresa: base.idEmpresa,
      idProyecto: base.idProyecto,
      precio: Number(base.precio ?? 0),
      inicial: Number(base.inicial ?? 0),
      numCuotas: Number(base.numCuotas ?? 0),
      manzana: base.manzana,
      numero: base.numero
    };
    this.seleccionadosProforma.update(lista => [...lista, item]);
  }

  private actualizarSeleccionProforma(lote: LoteEstado): void {
    if (!lote.id) return;
    this.seleccionadosProforma.update(lista => lista.map(x =>
      x.idLote === lote.id
        ? {
            ...x,
            precio: Number(lote.precio ?? 0),
            inicial: Number(lote.inicial ?? 0),
            numCuotas: Number(lote.numCuotas ?? 0)
          }
        : x));
  }

  limpiarSeleccionProforma(): void {
    this.seleccionadosProforma.set([]);
  }

  emitirProforma(): void {
    const lotes = this.seleccionadosProforma();
    if (!lotes.length) return;
    this.nuevaProforma.emit(lotes.map(x => ({ ...x })));
  }

  private estaDisponible(zona: Zona): boolean {
    return zona.estado === 'DISPONIBLE' && !zona.lote.ventaActiva;
  }

  private mostrarInfo(zona: Zona, event: Event): void {
    this.cancelarEdicion();
    this.loteInfo.set(zona.lote);
    const rect = this.viewport?.nativeElement.getBoundingClientRect();
    if (!rect) return;

    const mouse = event as MouseEvent;
    const ancho = 252;
    const alto = 320;
    const x = Number.isFinite(mouse.clientX)
      ? mouse.clientX - rect.left
      : rect.width / 2;
    const y = Number.isFinite(mouse.clientY)
      ? mouse.clientY - rect.top
      : rect.height / 2;

    const left = clamp(x - ancho / 2, 8, Math.max(8, rect.width - ancho - 8));
    let top = y - alto - 14;
    if (top < 8) {
      top = y + 18;
    }
    top = clamp(top, 8, Math.max(8, rect.height - alto - 8));

    this.infoPos.set({ x: left, y: top });
  }

  private claveDe(
    manzana: string,
    numero: string | number,
    programa = this.programaActual()
  ): string {
    const prog = (programa || '').trim().toUpperCase();
    if (prog) {
      const clavePrograma = claveLotePrograma(prog, manzana, numero);
      if (this.geo().has(clavePrograma)) return clavePrograma;
    }
    return claveLote(manzana, numero);
  }

  private aplicarZoom(factor: number): void {
    if (this.zoomTemporal !== 1) {
      this.commitZoomPreview();
    }

    const nueva = clamp(this.escala() * factor, 1, 5);

    this.zoomTemporal = 1;
    this.zoomPendiente = 1;
    this.zoomDom(1);

    this.zone.run(() => {
      this.escala.set(nueva);

      const p = nueva === 1
        ? { x: 0, y: 0 }
        : this.limitarPan(this.pan().x, this.pan().y);

      this.pan.set(p);
      this.ultimoPan = p;
      this.panDom(p.x, p.y);
    });
  }

  private previewZoom(factor: number): void {
    if (this.zoomTimer !== null) {
      clearTimeout(this.zoomTimer);
      this.zoomTimer = null;
    }

    const totalActual = this.escala() * this.zoomTemporal;
    const totalNuevo = clamp(totalActual * factor, 1, 5);
    this.zoomTemporal = totalNuevo / this.escala();
    this.zoomDom(this.zoomTemporal);

    this.zoomTimer = window.setTimeout(() => this.commitZoomPreview(), 160);
  }

  private commitZoomPreview(): void {
    if (this.zoomTimer !== null) {
      clearTimeout(this.zoomTimer);
      this.zoomTimer = null;
    }

    const nueva = clamp(this.escala() * this.zoomTemporal, 1, 5);
    const base = this.base();
    const canvas = this.canvas?.nativeElement;

    this.zoomTemporal = 1;
    this.zoomPendiente = 1;

    if (canvas) {
      canvas.style.width = `${base.w * nueva}px`;
      canvas.style.height = `${base.h * nueva}px`;
      canvas.style.setProperty('--zoom-preview', '1');
    }

    this.zone.run(() => {
      this.escala.set(nueva);

      const p = nueva === 1
        ? { x: 0, y: 0 }
        : this.limitarPan(this.pan().x, this.pan().y);

      this.pan.set(p);
      this.ultimoPan = p;
      this.panDom(p.x, p.y);
    });
  }

  private zoomDom(preview: number): void {
    this.zoomPendiente = preview;
    if (!this.canvas || this.rafZoom !== null) return;

    this.rafZoom = requestAnimationFrame(() => {
      this.rafZoom = null;
      this.canvas?.nativeElement.style.setProperty(
        '--zoom-preview',
        String(this.zoomPendiente)
      );
    });
  }

  private panDom(x: number, y: number): void {
    this.panPendiente = { x, y };
    if (!this.canvas || this.rafPan !== null) return;

    this.rafPan = requestAnimationFrame(() => {
      this.rafPan = null;
      const canvas = this.canvas?.nativeElement;
      if (!canvas) return;

      canvas.style.setProperty('--pan-x', `${this.panPendiente.x}px`);
      canvas.style.setProperty('--pan-y', `${this.panPendiente.y}px`);
    });
  }

  private limitarPan(x: number, y: number): { x: number; y: number } {
    const { w: vw, h: vh } = this.viewportSize();
    const { w: bw, h: bh } = this.base();
    const s = this.escala();
    const cw = bw * s;
    const ch = bh * s;
    const visW = this.rotado() ? ch : cw;
    const visH = this.rotado() ? cw : ch;
    const maxX = Math.max(0, (visW - vw) / 2 + 40);
    const maxY = Math.max(0, (visH - vh) / 2 + 40);

    return {
      x: clamp(x, -maxX, maxX),
      y: clamp(y, -maxY, maxY)
    };
  }
}

