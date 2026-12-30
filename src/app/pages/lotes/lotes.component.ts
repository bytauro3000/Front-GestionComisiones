import { Component, ElementRef, OnInit, OnDestroy, HostListener, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CurrencyFormatterDirective } from '../../directives/currency-formatter';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import Swal from 'sweetalert2';
import { LoteService, Lote, LoteSeparacion } from '../../services/lote.service';
import { EmpresaService, Empresa } from '../../services/empresa.service';
import { ProyectoService, Proyecto } from '../../services/proyecto.service';
import { AlertService } from '../../services/alert.service';
import { TokenService } from '../../auth/token.service';
import {
  SearchableSelectComponent,
  SelectOption
} from '../../components/searchable-select/searchable-select.component';
import {
  PlanoLotesComponent,
  LoteEstado
} from '../../components/plano-lotes/plano-lotes.component';
import { maxCuotasProyecto, PlanoConfig, planoParaProyecto } from '../../config/planos.config';
import type { LoteProformaSeleccion } from '../../services/proforma-ui.service';
import { ProformaService, Proforma } from '../../services/proforma.service';
import { ClienteService } from '../../services/cliente.service';
import { DeclectaService } from '../../services/decolecta.service';
import { TipoCambioService } from '../../services/tipo-cambio.service';
import { ProformaShareService } from '../../services/proforma-share.service';
import { nombreProyectoCompartir } from '../../utils/proyecto-share';

const redondear2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

interface ProformaRapidaForm {
  idCliente: number | null;
  numDocumento: string;
  nombres: string;
  apellidos: string;
  telefono: string;
  observaciones: string;
}

@Component({
  selector: 'app-lotes',
  standalone: true,
  imports: [CommonModule, FormsModule, SearchableSelectComponent, CurrencyFormatterDirective, PlanoLotesComponent],
  templateUrl: './lotes.component.html',
  styleUrl: './lotes.component.scss'
})
export class LotesComponent implements OnInit, OnDestroy {

  lotes: Lote[] = [];
  empresas: Empresa[] = [];
  proyectos: Proyecto[] = [];
  cargando = false;
  filtroProyecto: '' | number = '';
  filtroMz = '';
  filtroLt = '';
  filtroEstado: '' | 'DISPONIBLE' | 'RESERVADO' | 'RESERVADO_JEFE' | 'VENDIDO' = '';
  procesandoId: number | null = null;

  // Plano de lotes
  planoAbierto = false;
  readonly esAsociado: boolean;
  compartirAbierto = false;
  generandoEnlace = false;
  telefonoCompartir = '';
  enlaceCompartir = '';
  readonly contactPickerDisponible =
    typeof navigator !== 'undefined' && 'contacts' in navigator;

  // ── Paginación (el tamaño de página se adapta a la pantalla) ──────────────
  /** Filas/tarjetas por página según el ancho: móvil 6 · tablet 10 · escritorio 15. */
  tamanoPagina = 15;
  private _pagina = 0;
  private timerResize: ReturnType<typeof setTimeout> | null = null;

  /** Caché del filtro/orden: evita recalcular toda la lista en cada ciclo. */
  private _filtradosCache: Lote[] | null = null;
  private _filtradosKey = '';
  private lotesVersion = 0;

  // Modal crear/editar
  modalAbierto = false;
  modoEdicion = false;
  loteEditando: Lote | null = null;
  guardando = false;
  form: Lote = this.formVacio();

  // Crear proyecto al vuelo desde el modal de lote
  modalProyectoRapido = false;
  nombreProyectoRapido = '';
  creandoProyectoRapido = false;

  // Emisión directa de proforma desde el plano
  proformaAbierta = false;
  proformaSeleccion: LoteProformaSeleccion[] = [];
  proformaForm: ProformaRapidaForm = this.proformaFormVacio();
  proformaTipoCambio: number | null = null;
  proformaTipoCambioFecha = '';
  proformaTipoCambioFuente = '';
  proformaEmitida: Proforma | null = null;
  proformaGuardando = false;
  buscandoDniProforma = false;

  @ViewChild(PlanoLotesComponent) private planoLotes?: PlanoLotesComponent;
  @ViewChild('enlaceInput') private enlaceInput?: ElementRef<HTMLInputElement>;

  constructor(
    private loteService: LoteService,
    private empresaService: EmpresaService,
    private proyectoService: ProyectoService,
    private alert: AlertService,
    private tokenService: TokenService,
    private proformaService: ProformaService,
    private clienteService: ClienteService,
    private decolectaService: DeclectaService,
    private tipoCambioService: TipoCambioService,
    private proformaShare: ProformaShareService
  ) {
    this.esAsociado = this.tokenService.esAsociado();
  }

  ngOnInit(): void {
    this.ajustarTamanoPagina();
    this.cargarLotes();
    this.cargarEmpresas();
    this.cargarProyectos();
    this.cargarTipoCambioProforma();
  }

  @HostListener('window:app:data-changed')
  onRealtimeChange(): void {
    this.cargarLotes();
    this.cargarProyectos();
  }

  ngOnDestroy(): void {
    if (this.timerResize) clearTimeout(this.timerResize);
    this.bloquearScrollPlano(false);
  }

  private bloquearScrollPlano(bloquear: boolean): void {
    if (typeof document === 'undefined') return;
    document.body.style.overflow = bloquear ? 'hidden' : '';
  }

  @HostListener('window:gesturestart', ['$event'])
  onGestureStart(event: Event): void {
    if (this.planoAbierto || this.proformaAbierta) {
      event.preventDefault();
    }
  }

  cargarLotes(): void {
    this.cargando = true;
    this.loteService.listar().subscribe({
      next: (data) => {
        this.lotes = data;
        this.lotesVersion++;
        this.cargando = false;
      },
      error: () => {
        this.cargando = false;
        this.alert.toastError('Error al cargar los lotes', 'Error');
      }
    });
  }

  cargarEmpresas(): void {
    this.empresaService.listar().subscribe({
      next: (data) => {
        this.empresas = data;
      },
      error: () => {
        this.alert.toastError('Error al cargar las empresas', 'Error');
      }
    });
  }

  cargarProyectos(): void {
    this.proyectoService.listar().subscribe({
      next: (data) => {
        this.proyectos = data;
      },
      error: () => {
        this.alert.toastError('Error al cargar los proyectos', 'Error');
      }
    });
  }

  /** Proyectos ACTIVOS de la empresa elegida en el modal. */
  get proyectosDisponibles(): Proyecto[] {
    return this.proyectos.filter(p =>
      p.idEmpresa === this.form.idEmpresa && p.estado !== 'INACTIVO');
  }

  get empresaOptions(): SelectOption[] {
    return this.empresas
      .filter(e => e.id != null)
      .map(e => ({ id: e.id!, label: e.razonSocial, badge: e.ruc }));
  }

  get proyectoOptions(): SelectOption[] {
    return this.proyectosDisponibles
      .filter(p => p.id != null)
      .map(p => ({ id: p.id!, label: p.nombre }));
  }

  /** Al cambiar de empresa, descarta el proyecto si no pertenece a la nueva. */
  onEmpresaCambiada(valor: number | null): void {
    this.form.idEmpresa = valor ?? 0;
    if (this.form.idProyecto &&
        !this.proyectosDisponibles.some(p => p.id === this.form.idProyecto)) {
      this.form.idProyecto = undefined;
    }
  }

  // ── Crear proyecto al vuelo (desde el modal del lote) ─────────────────────

  abrirProyectoRapido(): void {
    if (!this.form.idEmpresa) {
      this.alert.toastWarning('Primero seleccione una empresa');
      return;
    }
    this.nombreProyectoRapido = '';
    this.modalProyectoRapido = true;
  }

  cerrarProyectoRapido(): void {
    this.modalProyectoRapido = false;
    this.nombreProyectoRapido = '';
  }

  crearProyectoRapido(): void {
    const nombre = this.nombreProyectoRapido.trim();
    if (!nombre) {
      this.alert.toastWarning('Escriba el nombre del proyecto');
      return;
    }
    if (this.creandoProyectoRapido) return;
    this.creandoProyectoRapido = true;

    this.proyectoService.crear({
      idEmpresa: this.form.idEmpresa,
      nombre,
      estado: 'ACTIVO'
    }).subscribe({
      next: (creado) => {
        this.creandoProyectoRapido = false;
        this.modalProyectoRapido = false;
        this.nombreProyectoRapido = '';
        this.proyectos = [...this.proyectos, creado];
        this.form.idProyecto = creado.id;
        this.alert.success('Proyecto creado y seleccionado');
      },
      error: (err) => {
        this.creandoProyectoRapido = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo crear el proyecto', 'Error');
      }
    });
  }

  /** Proyectos para el filtro (ordenados alfabéticamente). */
  get proyectosFiltro(): Proyecto[] {
    return [...this.proyectos].sort((a, b) =>
      (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' }));
  }

  get proyectoFiltro(): Proyecto | undefined {
    return this.filtroProyecto === ''
      ? undefined
      : this.proyectos.find(p => p.id === this.filtroProyecto);
  }

  get maxCuotasPermitidas(): number {
    const proyecto = this.proyectos.find(p => p.id === this.form.idProyecto);
    return maxCuotasProyecto(proyecto?.nombre ?? '');
  }

  get planActual(): PlanoConfig | null {
    const proyecto = this.proyectoFiltro;
    if (!proyecto) return null;
    return planoParaProyecto(proyecto.nombre);
  }

  get lotesDelProyecto(): Lote[] {
    if (this.filtroProyecto === '') return [];
    return this.lotes.filter(l => l.idProyecto === this.filtroProyecto);
  }

  get lotesParaPlano(): LoteEstado[] {
    const plan = this.planActual;
    return this.lotes.flatMap(l => {
      const planLote = planoParaProyecto(l.proyecto);

      if (plan?.incluirTodos) {
        // El plano combinado incluye VF + PV, pero nunca proyectos con
        // plano propio como Prudencia IV (misma numeración de lotes).
        if (planLote?.proyecto) return [];
      } else if (plan?.proyecto) {
        if (planLote !== plan) return [];
      } else if (planLote?.proyecto) {
        return [];
      }

      const programa = this.programaDeProyecto(l.idProyecto);
      return programa ? [{ ...l, programa, programaNombre: l.proyecto }] : [];
    });
  }

  /** Conteos por programa para la leyenda del plano (Villa Familia y Prudencia V). */
  conteosPlano(): {
    vf: { vendidos: number; separados: number; libres: number };
    pv: { vendidos: number; separados: number; libres: number };
  } {
    const lotes = this.lotesParaPlano;
    return {
      vf: this.contarPrograma(lotes, 'VF'),
      pv: this.contarPrograma(lotes, 'PV')
    };
  }

  private contarPrograma(lotes: LoteEstado[], programa: string):
      { vendidos: number; separados: number; libres: number } {
    const prog = programa.trim().toUpperCase();
    let vendidos = 0, separados = 0, libres = 0;
    for (const l of lotes) {
      if ((l.programa || '').trim().toUpperCase() !== prog) {
        continue;
      }
      const estado = String(l.estado || '').toUpperCase();
      if (l.ventaActiva || estado === 'VENDIDO') vendidos++;
      else if (estado === 'RESERVADO' || estado === 'SEPARADO' || estado === 'RESERVADO_JEFE') separados++;
      else libres++;
    }
    return { vendidos, separados, libres };
  }

  private programaDeProyecto(idProyecto?: number): string | null {
    if (idProyecto == null) return null;

    const proyecto = this.proyectos.find(p => p.id === idProyecto);
    if (!proyecto) return null;

    return planoParaProyecto(proyecto.nombre)?.programa ?? null;
  }

  abrirPlano(): void {
    if (!this.filtroProyecto) {
      this.alert.toastWarning('Selecciona un proyecto para ver su plano');
      return;
    }
    if (!this.planActual) {
      this.alert.toastWarning('Este proyecto todavía no tiene plano');
      return;
    }
    this.enlaceCompartir = '';
    this.telefonoCompartir = '';
    this.compartirAbierto = false;
    this.bloquearScrollPlano(true);
    this.planoAbierto = true;
  }

  cerrarPlano(): void {
    this.planoAbierto = false;
    if (!this.proformaAbierta) {
      this.bloquearScrollPlano(false);
    }
  }

  abrirProformaConLotes(lotes: LoteProformaSeleccion[]): void {
    if (!lotes.length) return;
    this.proformaSeleccion = lotes.map(l => ({ ...l }));
    this.proformaForm = this.proformaFormVacio();
    this.proformaEmitida = null;
    this.bloquearScrollPlano(true);
    this.proformaAbierta = true;
    this.cargarTipoCambioProforma();
  }

  cerrarProformaDirecta(): void {
    if (this.proformaGuardando) return;
    this.proformaEmitida = null;
    this.proformaAbierta = false;
    if (!this.planoAbierto) {
      this.bloquearScrollPlano(false);
    }
  }

  get nombreClienteProforma(): string {
    return `${this.proformaForm.nombres || ''} ${this.proformaForm.apellidos || ''}`.trim()
      || 'Cliente';
  }

  enviarProformaWhatsApp(): void {
    if (!this.proformaEmitida) return;
    const teniaTelefono = this.proformaShare.abrirWhatsApp(
      this.proformaEmitida,
      this.proformaForm.telefono,
      this.nombreClienteProforma,
      this.lotes
    );
    if (!teniaTelefono) {
      this.alert.toastWarning(
        'No hay celular registrado; elige el contacto en WhatsApp.');
    }
  }

  descargarProformaPdf(): void {
    if (!this.proformaEmitida) return;
    this.proformaShare.descargarPdf(
      this.proformaEmitida,
      () => this.alert.toastError('No se pudo generar el PDF', 'Error')
    );
  }

  async compartirProformaPdf(): Promise<void> {
    if (!this.proformaEmitida) return;
    const compartido = await this.proformaShare.compartirPdf(this.proformaEmitida);
    if (!compartido) {
      this.descargarProformaPdf();
      this.alert.toastInfo(
        'Tu navegador no permite adjuntar el PDF; se descargó para enviarlo manualmente.');
    }
  }

  quitarLoteProformaDirecta(indice: number): void {
    this.proformaSeleccion.splice(indice, 1);
  }

  private cargarTipoCambioProforma(): void {
    this.tipoCambioService.obtener().subscribe({
      next: (t) => {
        if (t?.venta) {
          this.proformaTipoCambio = t.venta;
          this.proformaTipoCambioFecha = t.fecha || t.fechaVenta || '';
          this.proformaTipoCambioFuente = t.fuente || '';
        }
      },
      error: () => undefined
    });
  }

  get totalProformaDirecta(): number {
    return this.proformaSeleccion.reduce(
      (s, l) => s + (Number(l.precio) || 0), 0);
  }

  saldoProformaDirecta(lote: LoteProformaSeleccion): number {
    return Math.max(0, redondear2(
      (Number(lote.precio) || 0) - (Number(lote.inicial) || 0)));
  }

  cuotaProformaDirecta(lote: LoteProformaSeleccion): number {
    const n = Number(lote.numCuotas) || 0;
    return n > 0 ? redondear2(this.saldoProformaDirecta(lote) / n) : 0;
  }

  onDocumentoProformaInput(): void {
    this.proformaForm.idCliente = null;
  }

  buscarDniProforma(): void {
    const doc = (this.proformaForm.numDocumento || '').trim();
    if (!/^\d{8}$/.test(doc)) {
      this.alert.toastWarning('El DNI debe tener 8 dígitos');
      return;
    }
    this.buscandoDniProforma = true;
    this.decolectaService.dni(doc).subscribe({
      next: (data) => {
        this.buscandoDniProforma = false;
        if (data.first_name) this.proformaForm.nombres = data.first_name;
        if (data.first_last_name) {
          this.proformaForm.apellidos = data.second_last_name
            ? `${data.first_last_name} ${data.second_last_name}`
            : data.first_last_name;
        }
        this.buscarClienteExistenteProforma(doc);
      },
      error: () => {
        this.buscandoDniProforma = false;
        this.buscarClienteExistenteProforma(doc);
      }
    });
  }

  private buscarClienteExistenteProforma(doc: string): void {
    this.clienteService.buscarPorDocumento(doc).subscribe({
      next: (c) => {
        this.proformaForm.idCliente = c.id ?? null;
        this.proformaForm.nombres = c.nombres || this.proformaForm.nombres;
        this.proformaForm.apellidos = c.apellidos || this.proformaForm.apellidos;
        this.proformaForm.telefono = c.telefono || this.proformaForm.telefono;
        this.alert.toastInfo('Cliente existente encontrado');
      },
      error: () => undefined
    });
  }

  async emitirProformaDirecta(): Promise<void> {
    if (this.proformaGuardando) return;

    const validas = this.proformaSeleccion.filter(
      l => l.idLote && Number(l.precio) > 0);
    if (!validas.length || validas.length !== this.proformaSeleccion.length) {
      this.alert.toastWarning('Cada lote debe tener un precio mayor a 0');
      return;
    }

    this.proformaGuardando = true;
    try {
      let planoImagen: string | null = null;
      try {
        planoImagen = await this.planoLotes?.generarImagenProforma(this.proformaSeleccion) ?? null;
      } catch (e) {
        console.error('No se pudo generar el plano para la proforma', e);
        this.alert.toastWarning(
          'No se pudo incluir el plano en el PDF de la proforma');
      }
      const idCliente = await this.resolverClienteProforma();
      const dto: Proforma = {
        idCliente,
        tipoCambio: this.proformaTipoCambio ?? undefined,
        observaciones: this.proformaForm.observaciones.trim()
          ? this.proformaForm.observaciones.trim()
          : null,
        planoImagen,
        detalles: validas.map(l => ({
          idLote: l.idLote,
          precioUnitario: Number(l.precio),
          inicial: l.inicial != null ? Number(l.inicial) : undefined,
          numCuotas: l.numCuotas != null ? Number(l.numCuotas) : undefined
        }))
      };
      const guardada = await firstValueFrom(this.proformaService.crear(dto));
      this.proformaGuardando = false;
      this.proformaEmitida = guardada;
      this.planoLotes?.limpiarSeleccionProforma();
    } catch (err: any) {
      this.proformaGuardando = false;
      this.alert.toastError(
        err?.error?.mensaje || 'No se pudo emitir la proforma', 'Error');
    }
  }

  private async resolverClienteProforma(): Promise<number | null> {
    if (this.proformaForm.idCliente) return this.proformaForm.idCliente;

    const doc = (this.proformaForm.numDocumento || '').trim();
    const nombres = (this.proformaForm.nombres || '').trim();
    if (!doc || !nombres) return null;

    try {
      const existente = await firstValueFrom(
        this.clienteService.buscarPorDocumento(doc));
      if (existente.id) return existente.id;
    } catch {
      // No existe: se crea como prospecto.
    }

    const creado = await firstValueFrom(this.clienteService.crear({
      tipoDocumento: 'DNI',
      numDocumento: doc,
      nombres,
      apellidos: this.proformaForm.apellidos.trim() || undefined,
      telefono: this.proformaForm.telefono.trim() || undefined,
      prospecto: true,
      estadoSeguimiento: 'NUEVO'
    }));
    return creado.id ?? null;
  }

  compartirPlano(): void {
    const proyecto = this.proyectoFiltro;
    if (!proyecto?.id || this.generandoEnlace) return;

    this.generandoEnlace = true;
    this.enlaceCompartir = '';
    this.proyectoService.obtenerTokenPlanoPublico(proyecto.id).subscribe({
      next: ({ token }) => {
        this.generandoEnlace = false;
        const nombre = nombreProyectoCompartir(proyecto.nombre) || 'PROYECTO';
        this.enlaceCompartir = `${window.location.origin}/plano/${token}?v=4&p=${encodeURIComponent(nombre)}`;
        this.telefonoCompartir = '';
        this.compartirAbierto = true;
      },
      error: () => {
        this.generandoEnlace = false;
        this.alert.toastError('No se pudo generar el enlace del plano', 'Error');
      }
    });
  }

  cerrarCompartir(): void {
    this.compartirAbierto = false;
  }

  elegirContacto(): void {
    const contacts = (navigator as any).contacts;
    if (!contacts?.select) {
      this.alert.toastWarning('Este navegador no permite elegir contactos');
      return;
    }

    contacts.select(['tel'], { multiple: false })
      .then((resultado: Array<{ tel?: string[] }>) => {
        const telefono = resultado?.[0]?.tel?.[0];
        if (telefono) {
          this.telefonoCompartir = telefono;
        }
      })
      .catch(() => {
        // El usuario canceló el selector.
      });
  }

  abrirWhatsApp(): void {
    if (!this.enlaceCompartir) return;

    const telefono = this.telefonoCompartir.replace(/\D/g, '');
    const nombre = nombreProyectoCompartir(this.proyectoFiltro?.nombre || '') || 'PROYECTO';
    const mensaje = encodeURIComponent(
      `Plano Actualizado del ${nombre}: ${this.enlaceCompartir}`
    );
    const destino = telefono
      ? `https://wa.me/${telefono}?text=${mensaje}`
      : `https://wa.me/?text=${mensaje}`;

    window.open(destino, '_blank', 'noopener,noreferrer');
    this.compartirAbierto = false;
  }

  async compartirNativo(): Promise<void> {
    if (!this.enlaceCompartir) return;

    if (typeof navigator.share === 'function') {
      try {
        const nombre = nombreProyectoCompartir(this.proyectoFiltro?.nombre || '') || 'PROYECTO';
        const datos = {
          title: `Closure | Plano Actualizado de ${nombre}`,
          url: this.enlaceCompartir
        };
        const puedeCompartir = (navigator as any).canShare;
        if (!puedeCompartir || puedeCompartir.call(navigator, datos)) {
          await navigator.share(datos);
          return;
        }
      } catch (e) {
        if ((e as any)?.name === 'AbortError') return;
      }
    }

    this.alert.toastInfo('Usa "Copiar enlace" o "Abrir WhatsApp"');
  }

  seleccionarEnlace(event: Event): void {
    (event.target as HTMLInputElement | null)?.select();
  }

  async copiarEnlace(): Promise<void> {
    if (!this.enlaceCompartir) return;
    try {
      await navigator.clipboard.writeText(this.enlaceCompartir);
      this.alert.toastSuccess('Enlace copiado');
    } catch {
      const input = this.enlaceInput?.nativeElement;
      if (!input) return;
      input.select();
      try {
        document.execCommand('copy');
        this.alert.toastSuccess('Enlace copiado');
      } catch {
        this.alert.toastWarning('Copia el enlace manualmente');
      }
    }
  }

  /**
   * Filtro combinado (proyecto + Mz + Lt) aplicado al instante sobre la lista
   * ya descargada, y orden natural: primero manzana, luego número de lote.
   */
  get xFiltrados(): Lote[] {
    const key = `${this.lotesVersion}|${this.filtroProyecto}|${this.filtroMz}|${this.filtroLt}|${this.filtroEstado}`;
    if (key !== this._filtradosKey) {
      this._filtradosCache = this.calcularFiltrados();
      this._filtradosKey = key;
    }
    return this._filtradosCache ?? [];
  }

  private calcularFiltrados(): Lote[] {
    let lista = [...this.lotes];

    if (this.filtroProyecto !== '' && this.filtroProyecto != null) {
      lista = lista.filter(l => l.idProyecto === this.filtroProyecto);
    }

    const mz = this.filtroMz.trim().toUpperCase();
    if (mz) {
      lista = lista.filter(l => (l.manzana || '').trim().toUpperCase() === mz);
    }

    const lt = this.filtroLt.trim().toUpperCase();
    if (lt) {
      lista = lista.filter(l => (l.numero || '').trim().toUpperCase() === lt);
    }

    if (this.filtroEstado) {
      lista = lista.filter(l => l.estado === this.filtroEstado);
    }

    return lista.sort((a, b) => {
      const cmpMz = this.compararNatural(a.manzana, b.manzana);
      if (cmpMz !== 0) return cmpMz;
      const cmpLt = this.compararNatural(a.numero, b.numero);
      if (cmpLt !== 0) return cmpLt;
      return (a.id ?? 0) - (b.id ?? 0);
    });
  }

  /** Orden natural: la letra precedes al número, y 2 antes que 10. */
  private compararNatural(a: string, b: string): number {
    return (a || '').trim().localeCompare((b || '').trim(), 'es', {
      numeric: true,
      sensitivity: 'base'
    });
  }

  // ── Paginación (tamaño adaptativo + control de página) ────────────────────

  /** Página vigente, siempre dentro del rango de páginas actuales. */
  get pagina(): number {
    return Math.min(this._pagina, Math.max(0, this.totalPaginas - 1));
  }

  set pagina(n: number) {
    const max = Math.max(0, this.totalPaginas - 1);
    this._pagina = Math.min(Math.max(0, n), max);
  }

  get totalPaginas(): number {
    return Math.max(1, Math.ceil(this.xFiltrados.length / this.tamanoPagina));
  }

  /** Solo los lotes de la página actual. */
  get lotesPagina(): Lote[] {
    const inicio = this.pagina * this.tamanoPagina;
    return this.xFiltrados.slice(inicio, inicio + this.tamanoPagina);
  }

  get rangoInicio(): number {
    return this.xFiltrados.length ? this.pagina * this.tamanoPagina + 1 : 0;
  }

  get rangoFin(): number {
    return Math.min((this.pagina + 1) * this.tamanoPagina, this.xFiltrados.length);
  }

  /** Ventana de números de página (-1 = "…"); primera y última siempre visibles. */
  get ventanaPaginas(): number[] {
    const total = this.totalPaginas;
    const actual = this.pagina;
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i);
    }
    const elegidos = [...new Set(
      [0, total - 1, actual - 1, actual, actual + 1].filter(n => n >= 0 && n < total)
    )].sort((a, b) => a - b);

    const salida: number[] = [];
    let previo = -2;
    for (const n of elegidos) {
      if (n - previo > 1 && salida.length > 0) salida.push(-1);
      salida.push(n);
      previo = n;
    }
    return salida;
  }

  /** Va a la página indicada (el setter recorta al rango válido). */
  irPagina(n: number): void {
    this.pagina = n;
  }

  /** Al cambiar un filtro se vuelve a la primera página. */
  alCambiarFiltro(): void {
    this.pagina = 0;
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.timerResize) clearTimeout(this.timerResize);
    this.timerResize = setTimeout(() => this.ajustarTamanoPagina(), 150);
  }

  /** Ajusta cuántas filas/tarjetas caben por página según el ancho de ventana. */
  private ajustarTamanoPagina(): void {
    const ancho = typeof window !== 'undefined' ? window.innerWidth : 1024;
    this.tamanoPagina = ancho <= 576 ? 6 : ancho <= 768 ? 10 : 15;
  }

  // ── Cálculo de cuotas (misma lógica que la vista "registrar contrato") ─────

  /** Saldo financiable = max(0, precio − inicial). */
  get saldoCalc(): number {
    return Math.max(0, redondear2((this.form.precio || 0) - (this.form.inicial || 0)));
  }

  /** Cuota mensual = saldo / n° de cuotas, redondeada a 2 decimales. */
  get cuotaMensual(): number {
    const n = this.form.numCuotas || 0;
    return n > 0 ? redondear2(this.saldoCalc / n) : 0;
  }

  /** Última cuota: absorbe solo la diferencia de centavos. */
  get ultimaCuota(): number {
    const n = this.form.numCuotas || 0;
    if (n <= 0) return 0;
    return redondear2(this.saldoCalc - this.cuotaMensual * (n - 1));
  }

  get tieneResiduo(): boolean {
    return Math.abs(this.ultimaCuota - this.cuotaMensual) >= 0.01;
  }

  formatearMoneda(v: number): string {
    return '$ ' + new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(v || 0);
  }

  /** Cuota de un lote de la tabla (usa el saldo guardado). */
  cuotaDe(l: Lote): string {
    const n = l.numCuotas || 0;
    if (n <= 0) return '';
    const saldo = l.saldo != null
      ? l.saldo
      : Math.max(0, (l.precio || 0) - (l.inicial || 0));
    if (saldo <= 0) return '';
    return this.formatearMoneda(redondear2(saldo / n));
  }

  /** Sugiere precio final = área × precio/m² (el usuario puede sobreescribirlo). */
  sugerirPrecio(): void {
    const area = Number(this.form.areaM2) || 0;
    const precioM2 = Number(this.form.precioM2) || 0;
    if (area > 0 && precioM2 > 0) {
      this.form.precio = Math.round(area * precioM2 * 100) / 100;
    }
  }

  // ── Crear / Editar ────────────────────────────────────────────────────────

  abrirCrear(): void {
    this.modoEdicion = false;
    this.loteEditando = null;
    this.form = this.formVacio();
    this.modalAbierto = true;
  }

  abrirEditar(lote: Lote): void {
    this.modoEdicion = true;
    this.loteEditando = lote;
    this.form = { ...lote, estado: lote.estado || 'DISPONIBLE' };
    this.modalAbierto = true;
  }

  cerrarModal(): void {
    this.modalAbierto = false;
  }

  async guardar(): Promise<void> {
    if (this.guardando) return;

    if (!this.form.idEmpresa) {
      this.alert.toastWarning('Seleccione una empresa');
      return;
    }
    if (!this.form.idProyecto) {
      this.alert.toastWarning('Seleccione un proyecto');
      return;
    }
    if (!this.form.manzana || !this.form.manzana.trim()) {
      this.alert.toastWarning('La manzana es obligatoria');
      return;
    }
    if (!this.form.numero || !this.form.numero.trim()) {
      this.alert.toastWarning('El número de lote es obligatorio');
      return;
    }
    if (!this.form.precio || this.form.precio <= 0) {
      this.alert.toastWarning('El precio debe ser mayor a 0');
      return;
    }
    if (this.form.inicial != null && this.form.inicial > this.form.precio) {
      this.alert.toastWarning('La inicial no puede superar el precio del lote');
      return;
    }
    if (this.form.numCuotas != null &&
        (this.form.numCuotas < 0 || this.form.numCuotas > this.maxCuotasPermitidas)) {
      this.alert.toastWarning(
        `El número de cuotas debe estar entre 0 y ${this.maxCuotasPermitidas}`);
      return;
    }

    if (this.modoEdicion) {
      const ok = await this.alert.confirmarEdicion(
        `¿Guardar los cambios del lote <strong>Mz.${this.form.manzana} Lt.${this.form.numero}</strong>?`);
      if (!ok) return;
    }

    this.guardando = true;
    const dto: Lote = {
      idEmpresa: this.form.idEmpresa,
      idProyecto: this.form.idProyecto,
      proyecto: '', // el backend lo resuelve desde idProyecto
      manzana: this.form.manzana,
      numero: this.form.numero,
      descripcion: this.form.descripcion,
      areaM2: this.form.areaM2,
      precioM2: this.form.precioM2,
      precio: this.form.precio,
      inicial: this.form.inicial,
      numCuotas: this.form.numCuotas,
      estado: this.form.estado
    };
    const peticion = this.modoEdicion && this.loteEditando
      ? this.loteService.editar(this.loteEditando.id!, dto)
      : this.loteService.crear(dto);

    peticion.subscribe({
      next: () => {
        this.guardando = false;
        this.modalAbierto = false;
        this.alert.success(this.modoEdicion ? 'Lote actualizado' : 'Lote creado');
        this.cargarLotes();
      },
      error: (err) => {
        this.guardando = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo guardar el lote', 'Error');
      }
    });
  }

  // ── Eliminar ──────────────────────────────────────────────────────────────

  eliminar(lote: Lote): void {
    Swal.fire({
      title: 'Eliminar lote',
      html: `¿Eliminar el lote <strong>${lote.proyecto} Mz.${lote.manzana} Lt.${lote.numero}</strong>?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ef4444'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.procesandoId = lote.id ?? null;
      this.loteService.eliminar(lote.id!).subscribe({
        next: () => {
          this.procesandoId = null;
          this.alert.success('Lote eliminado');
          this.cargarLotes();
        },
        error: (err) => {
          this.procesandoId = null;
          this.alert.toastError(err?.error?.mensaje || 'No se pudo eliminar el lote', 'Error');
        }
      });
    });
  }

  // ── Switch de estado (marcar VENDIDO sin entrar a editar) ─────────────────

  /**
   * Alterna el lote entre VENDIDO y DISPONIBLE desde la tabla.
   * Al marcar VENDIDO pide un motivo opcional (venta de otro vendedor /
   * oficina actualizó el plano). No crea venta en "Mis ventas".
   */
  alternarVendido(lote: Lote, event: Event): void {
    const input = event.target as HTMLInputElement;
    const marcarVendido = input.checked;
    // Revertir el switch hasta que el servidor confirme; Angular lo reajusta
    // solo cuando cambia lote.estado (la expresión del [checked]).
    input.checked = !marcarVendido;

    if (marcarVendido) {
      Swal.fire({
        title: 'Marcar como VENDIDO',
        html: `Lote <strong>${lote.proyecto} Mz.${lote.manzana} Lt.${lote.numero}</strong><br>` +
              `<small>Saldrá de la venta nueva. No se creará una venta en "Mis ventas".</small>`,
        input: 'textarea',
        inputPlaceholder: 'Motivo (opcional). Ej.: venta de otro vendedor, oficina actualizó el plano',
        inputAttributes: { maxlength: '300', 'aria-label': 'Motivo' },
        showCancelButton: true,
        confirmButtonText: 'Marcar vendido',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#10b981'
      }).then((result) => {
        if (!result.isConfirmed) return;
        const motivo = ((result.value as string) || '').trim();
        this.aplicarCambioEstado(lote, 'VENDIDO', motivo || undefined);
      });
    } else {
      Swal.fire({
        title: 'Devolver a DISPONIBLE',
        html: `Lote <strong>${lote.proyecto} Mz.${lote.manzana} Lt.${lote.numero}</strong><br>` +
              `<small>Volverá a estar disponible para venta.</small>`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Sí, devolver',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#4f46e5'
      }).then((result) => {
        if (!result.isConfirmed) return;
        this.aplicarCambioEstado(lote, 'DISPONIBLE');
      });
    }
  }

  /**
   * Marca/libera un lote como reservado por la jefa (control interno, verde).
   * Solo lo usa el jefe del grupo; no crea separación ni cliente.
   */
  alternarJefe(lote: Lote): void {
    if (this.esAsociado || lote.ventaActiva) return;
    const esJefe = lote.estado === 'RESERVADO_JEFE';
    Swal.fire({
      title: esJefe ? 'Liberar reserva de jefe' : 'Reservar para jefe',
      html: `Lote <strong>${lote.proyecto} Mz.${lote.manzana} Lt.${lote.numero}</strong><br>` +
            `<small>${esJefe
              ? 'El lote volverá a estar disponible para los vendedores.'
              : 'Se verá en verde solo en el plano interno; los vendedores no podrán venderlo ni separarlo.'}</small>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: esJefe ? 'Sí, liberar' : 'Sí, reservar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: esJefe ? '#4f46e5' : '#16a34a'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.aplicarCambioEstado(lote, esJefe ? 'DISPONIBLE' : 'RESERVADO_JEFE');
    });
  }

  private aplicarCambioEstado(lote: Lote, estado: string, motivo?: string): void {
    this.procesandoId = lote.id ?? null;
    this.loteService.cambiarEstado(lote.id!, estado, motivo).subscribe({
      next: (actualizado) => {
        this.procesandoId = null;
        this.lotes = this.lotes.map(l => l.id === actualizado.id ? actualizado : l);
        this.lotesVersion++;
        const mensaje = estado === 'VENDIDO'
          ? 'Lote marcado como VENDIDO'
          : estado === 'RESERVADO_JEFE'
            ? 'Lote reservado para jefe (control interno)'
            : 'Lote devuelto a DISPONIBLE';
        this.alert.success(mensaje);
      },
      error: (err) => {
        this.procesandoId = null;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo cambiar el estado', 'Error');
        this.cargarLotes(); // resincroniza el switch con el estado real
      }
    });
  }

  // ── Separaciones (reservas con plazo) ────────────────────────────────────
  modalSeparacion = false;
  loteSeparando: Lote | null = null;
  separando = false;
  /** 15 días = $50 · 1 mes = $100 (se pueden ajustar). */
  readonly separacionPresets = [
    { dias: 15, monto: 50, etiqueta: '15 días · $50' },
    { dias: 30, monto: 100, etiqueta: '1 mes · $100' }
  ];
  sepFechaVence = '';
  sepMonto: number | null = null;
  sepAjena = false;
  sepNota = '';

  /** Abre el diálogo de separación para un lote disponible. */
  abrirSeparar(lote: Lote): void {
    if (lote.estado === 'VENDIDO' || lote.estado === 'RESERVADO_JEFE' || lote.ventaActiva) {
      this.alert.toastWarning('Ese lote no está disponible para separar');
      return;
    }
    this.loteSeparando = lote;
    this.sepAjena = false;
    this.sepNota = '';
    this.aplicarPreset(this.separacionPresets[0]);
    this.modalSeparacion = true;
  }

  /** Fecha límite para un plazo dado (hoy + n días), en formato yyyy-MM-dd. */
  fechaDesde(dias: number): string {
    const d = new Date();
    d.setDate(d.getDate() + dias);
    return d.toISOString().slice(0, 10);
  }

  /** Atajo de plazo: 15 días ($50) o 1 mes ($100). */
  aplicarPreset(preset: { dias: number; monto: number }): void {
    this.sepFechaVence = this.fechaDesde(preset.dias);
    this.sepMonto = preset.monto;
  }

  cerrarSeparar(): void {
    this.modalSeparacion = false;
    this.loteSeparando = null;
  }

  confirmarSeparar(): void {
    if (!this.loteSeparando || this.separando) return;
    if (!this.sepAjena && !this.sepFechaVence) {
      this.alert.toastWarning('Indique la fecha de vencimiento');
      return;
    }
    const dto: LoteSeparacion = {
      fechaVence: this.sepAjena ? undefined : this.sepFechaVence,
      monto: this.sepMonto ?? undefined,
      ajena: this.sepAjena,
      nota: this.sepNota?.trim() || undefined
    };
    this.separando = true;
    this.loteService.separar(this.loteSeparando.id!, dto).subscribe({
      next: (actualizado) => {
        this.separando = false;
        this.cerrarSeparar();
        this.alert.success(
          this.sepAjena ? 'Separación externa registrada' : 'Lote separado');
        this.lotes = this.lotes.map(l => l.id === actualizado.id ? actualizado : l);
        this.lotesVersion++;
      },
      error: (err) => {
        this.separando = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo separar el lote', 'Error');
      }
    });
  }

  /** Libera una separación: el lote vuelve a DISPONIBLE. */
  liberarSeparacion(lote: Lote): void {
    Swal.fire({
      title: 'Liberar separación',
      html: `¿Liberar el lote <strong>${lote.proyecto} Mz.${lote.manzana} Lt.${lote.numero}</strong>?<br>` +
            `<small>Volverá a estar disponible.</small>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sí, liberar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#4f46e5'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.procesandoId = lote.id ?? null;
      this.loteService.liberarSeparacion(lote.id!).subscribe({
        next: (actualizado) => {
          this.procesandoId = null;
          this.alert.success('Separación liberada');
          this.lotes = this.lotes.map(l => l.id === actualizado.id ? actualizado : l);
          this.lotesVersion++;
        },
        error: (err) => {
          this.procesandoId = null;
          this.alert.toastError(err?.error?.mensaje || 'No se pudo liberar la separación', 'Error');
        }
      });
    });
  }

  /** Días que faltan para que venza la separación (negativo = vencida). */
  diasRestantes(lote: Lote): number {
    if (!lote.fechaVinceSeparacion) return 0;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const fin = new Date(lote.fechaVinceSeparacion + 'T00:00:00');
    return Math.round((fin.getTime() - hoy.getTime()) / 86400000);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private proformaFormVacio(): ProformaRapidaForm {
    return {
      idCliente: null,
      numDocumento: '',
      nombres: '',
      apellidos: '',
      telefono: '',
      observaciones: ''
    };
  }

  private formVacio(): Lote {
    return {
      idEmpresa: 0,
      idProyecto: undefined,
      proyecto: '',
      manzana: '',
      numero: '',
      descripcion: '',
      areaM2: undefined,
      precioM2: undefined,
      precio: 0,
      inicial: undefined,
      saldo: undefined,
      numCuotas: 150,
      estado: 'DISPONIBLE'
    };
  }
}
