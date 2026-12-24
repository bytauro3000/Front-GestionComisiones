import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import Swal from 'sweetalert2';
import { LoteService, Lote } from '../../services/lote.service';
import { EmpresaService, Empresa } from '../../services/empresa.service';
import { ProyectoService, Proyecto } from '../../services/proyecto.service';
import { DeclectaService } from '../../services/decolecta.service';
import { CurrencyFormatterDirective } from '../../directives/currency-formatter';
import { AlertService } from '../../services/alert.service';
import {
  Separacion,
  SeparacionEditar,
  SeparacionLote,
  SeparacionService
} from '../../services/separacion.service';
import { Asociado, AsociadoService } from '../../services/asociado.service';
import { Cliente, ClienteService } from '../../services/cliente.service';
import { TokenService } from '../../auth/token.service';
import {
  SearchableSelectComponent,
  SelectOption
} from '../../components/searchable-select/searchable-select.component';
import { PlanoLotesComponent, LoteEstado } from '../../components/plano-lotes/plano-lotes.component';
import { planoParaProyecto, PlanoConfig } from '../../config/planos.config';

interface FilaSep {
  idProyecto: number | null;
  idLote: number | null;
  precio: number | null;
  inicial: number | null;
  numCuotas: number | null;
  areaM2: number | null;
  precioM2: number | null;
}

interface AvisoSeparacion {
  separacion: Separacion;
  lote: SeparacionLote;
  dias: number;
}

interface SeparacionForm {
  fechaSeparacion: string;
  fechaVence: string;
  idCliente: number | null;
  clienteNombres: string;
  clienteApellidos: string;
  clienteDocumento: string;
  clienteTelefono: string;
  monto: number | null;
  plazoDias: number | null;
  moneda: 'USD' | 'PEN';
  ajena: boolean;
  nota: string;
  idVendedorAsociado: number | null;
  filas: FilaSep[];
}

@Component({
  selector: 'app-separaciones',
  standalone: true,
  imports: [CommonModule, FormsModule, CurrencyFormatterDirective, SearchableSelectComponent, PlanoLotesComponent],
  templateUrl: './separaciones.component.html',
  styleUrl: './separaciones.component.scss'
})
export class SeparacionesComponent implements OnInit, OnDestroy {

  separaciones: Separacion[] = [];
  cargando = false;
  procesandoId: number | null = null;
  filtroTipo: '' | 'PROPIA' | 'AJENA' = '';
  filtroProyecto: '' | number = '';
  filtroMz = '';
  filtroLt = '';

  empresas: Empresa[] = [];
  proyectos: Proyecto[] = [];
  lotes: Lote[] = [];
  asociados: Asociado[] = [];
  clientes: Cliente[] = [];

  readonly esAsociado: boolean;
  readonly idJefe: number | null;
  readonly idUsuario: number | null;
  modalAbierto = false;
  modoEdicion = false;
  separacionEditando: Separacion | null = null;
  guardando = false;
  form: SeparacionForm = this.formVacio();

  clienteModalAbierto = false;
  guardandoCliente = false;
  buscandoDniCliente = false;
  nuevoCliente: Cliente = {
    tipoDocumento: 'DNI',
    numDocumento: '',
    nombres: '',
    apellidos: '',
    telefono: '',
    correo: '',
    direccion: '',
    prospecto: false,
    creadoEnSeparacion: true,
    idVendedorAsociado: null
  };

  readonly diasAviso = 7;
  private recargaTimer: ReturnType<typeof setTimeout> | null = null;
  private idEditarRuta: number | null = null;
  private abiertaDesdeRuta = false;

  readonly presets: Array<{
    dias?: number; meses?: number; monto: number; etiqueta: string;
  }> = [
    { dias: 15, monto: 50, etiqueta: '15 días' },
    { meses: 1, monto: 100, etiqueta: '1 mes' }
  ];

  /** Si el plazo se eligió por mes calendario, se conserva esa unidad al recalcular. */
  private plazoEnMeses = 0;
  presetSeleccionado: string | null = null;

  constructor(
    private loteService: LoteService,
    private empresaService: EmpresaService,
    private proyectoService: ProyectoService,
    private decolectaService: DeclectaService,
    private separacionService: SeparacionService,
    private asociadoService: AsociadoService,
    private clienteService: ClienteService,
    tokenService: TokenService,
    private alert: AlertService,
    private router: Router,
    private route: ActivatedRoute
  ) {
    this.esAsociado = tokenService.esAsociado();
    this.idJefe = tokenService.esVendedorJefe() ? tokenService.getIdUsuario() : null;
    this.idUsuario = tokenService.getIdUsuario();
  }

  ngOnInit(): void {
    const idRuta = Number(this.route.snapshot.paramMap.get('id'));
    this.idEditarRuta = Number.isFinite(idRuta) && idRuta > 0 ? idRuta : null;
    this.cargar();
    this.cargarCatalogos();
  }

  ngOnDestroy(): void {
    if (this.recargaTimer) {
      clearTimeout(this.recargaTimer);
      this.recargaTimer = null;
    }
  }

  @HostListener('window:app:data-changed')
  onRealtimeChange(): void {
    // Varias liberaciones del scheduler llegan casi juntas: una sola recarga.
    if (this.recargaTimer) clearTimeout(this.recargaTimer);
    this.recargaTimer = setTimeout(() => {
      this.recargaTimer = null;
      this.cargar();
      this.cargarCatalogos();
    }, 500);
  }

  cargar(): void {
    this.cargando = true;
    this.separacionService.listar().subscribe({
      next: (data) => {
        this.separaciones = data;
        this.cargando = false;
        this.abrirEdicionPendiente();
      },
      error: () => {
        this.cargando = false;
        this.alert.toastError('Error al cargar las separaciones', 'Error');
      }
    });
  }

  private cargarCatalogos(): void {
    this.empresaService.listar().subscribe({ next: (d) => (this.empresas = d), error: () => undefined });
    this.proyectoService.listar().subscribe({ next: (d) => (this.proyectos = d), error: () => undefined });
    this.loteService.listar().subscribe({ next: (d) => (this.lotes = d), error: () => undefined });
    this.clienteService.listar().subscribe({
      next: (d) => {
        this.clientes = d;
        this.intentarVincularClienteLegacy();
      },
      error: () => undefined
    });
    if (!this.esAsociado) {
      this.asociadoService.listar().subscribe({
        next: (d) => (this.asociados = d.filter(a => a.estado === 'activo')),
        error: () => undefined
      });
    }
  }

  private abrirEdicionPendiente(): void {
    const id = this.idEditarRuta;
    if (id == null) return;
    this.idEditarRuta = null;

    const separacion = this.separaciones.find(s => s.id === id);
    if (!separacion) {
      this.alert.toastWarning('La separación ya no está disponible');
      this.volverALista();
      return;
    }
    if (!this.estaVigente(separacion)) {
      this.alert.toastWarning('La separación ya no está vigente');
      this.volverALista();
      return;
    }
    this.abiertaDesdeRuta = true;
    this.abrirEditar(separacion);
  }

  get proyectosFiltro(): Proyecto[] {
    return [...this.proyectos].sort((a, b) =>
      (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' }));
  }

  get proyectoFiltro(): Proyecto | undefined {
    if (this.filtroProyecto === '' || this.filtroProyecto == null) return undefined;
    return this.proyectos.find(p => p.id === this.filtroProyecto);
  }

  get planActual(): PlanoConfig | null {
    const p = this.proyectoFiltro;
    return p ? planoParaProyecto(p.nombre) : null;
  }

  get lotesParaPlano(): LoteEstado[] {
    const plan = this.planActual;
    if (!plan) return [];
    return this.lotes.flatMap(l => {
      const planLote = planoParaProyecto(l.proyecto);
      if (plan.incluirTodos) {
        // Plano combinado VF+PV: excluye proyectos con plano propio (Prudencia IV, Viña Imperial).
        if (planLote?.proyecto) return [];
      } else if (plan.proyecto) {
        if (planLote !== plan) return [];
      } else if (planLote?.proyecto) {
        return [];
      }
      const programa = this.programaDeProyecto(l.idProyecto);
      return programa ? [{ ...l, programa, programaNombre: l.proyecto }] : [];
    });
  }

  private programaDeProyecto(idProyecto?: number): string | null {
    if (idProyecto == null) return null;
    const proyecto = this.proyectos.find(p => p.id === idProyecto);
    if (!proyecto) return null;
    return planoParaProyecto(proyecto.nombre)?.programa ?? null;
  }

  get xFiltradas(): Separacion[] {
    let lista = this.separaciones;

    if (this.filtroTipo) {
      lista = lista.filter(s => this.filtroTipo === 'AJENA' ? s.ajena : !s.ajena);
    }

    if (this.filtroProyecto !== '' && this.filtroProyecto != null) {
      const idProyecto = Number(this.filtroProyecto);
      lista = lista.filter(s => (s.lotes || []).some(l => this.loteDe(l.idLote)?.idProyecto === idProyecto));
    }

    const mz = this.filtroMz.trim().toUpperCase();
    if (mz) {
      lista = lista.filter(s => (s.lotes || []).some(l => (l.manzana || '').trim().toUpperCase() === mz));
    }

    const lt = this.filtroLt.trim().toUpperCase();
    if (lt) {
      lista = lista.filter(s => (s.lotes || []).some(l => (l.numero || '').trim().toUpperCase() === lt));
    }

    return lista;
  }

  private loteDe(idLote: number): Lote | undefined {
    return this.lotes.find(l => l.id === idLote);
  }

  diasRestantes(vence?: string | null): number {
    if (!vence) return 0;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const fin = new Date(vence + 'T00:00:00');
    return Math.round((fin.getTime() - hoy.getTime()) / 86400000);
  }

  private estaVigente(s: Separacion): boolean {
    const estado = String(s.estado || '').toUpperCase();
    return estado === 'RESERVADA' || estado === 'EN_PROCESO';
  }

  porVencer(s: Separacion): boolean {
    return !s.ajena
      && !!s.fechaVence
      && this.estaVigente(s)
      && this.diasRestantes(s.fechaVence) <= this.diasAviso;
  }

  vencida(s: Separacion): boolean {
    return String(s.estado || '').toUpperCase() === 'VENCIDA'
      || this.diasRestantes(s.fechaVence) < 0;
  }

  /** Una entrada por lote: el aviso no muestra el número de recibo. */
  get avisosPorVencer(): AvisoSeparacion[] {
    const avisos: AvisoSeparacion[] = [];
    for (const separacion of this.separaciones) {
      if (separacion.ajena || !separacion.fechaVence) continue;
      if (!this.estaVigente(separacion)) continue;
      const dias = this.diasRestantes(separacion.fechaVence);
      if (dias > this.diasAviso) continue;
      for (const lote of separacion.lotes || []) {
        avisos.push({ separacion, lote, dias });
      }
    }
    return avisos.sort((a, b) => a.dias - b.dias);
  }

  textoDias(dias: number): string {
    if (dias === 0) return 'Vence hoy';
    if (dias > 0) return `Vence en ${dias} día${dias === 1 ? '' : 's'}`;
    const pasados = Math.abs(dias);
    return `Vencida hace ${pasados} día${pasados === 1 ? '' : 's'}`;
  }

  // ── Nueva separación ──────────────────────────────────────────────────────

  abrirNueva(): void {
    this.abiertaDesdeRuta = false;
    this.modoEdicion = false;
    this.separacionEditando = null;
    this.form = this.formVacio();
    this.form.fechaSeparacion = this.hoy();
    this.form.idVendedorAsociado = this.esAsociado ? null : this.idJefe;
    this.form.ajena = false;
    this.clienteModalAbierto = false;
    this.onVendedorChange();
    this.aplicarPreset(this.presets[1]);
    this.modalAbierto = true;
  }

  abrirEditar(s: Separacion): void {
    this.modoEdicion = true;
    this.separacionEditando = s;
    const nombre = this.dividirNombreCompleto(s.clienteNombres);
    this.form = {
      fechaSeparacion: s.fechaSeparacion || this.hoy(),
      fechaVence: s.fechaVence || '',
      idCliente: s.idCliente ?? null,
      clienteNombres: nombre.nombres,
      clienteApellidos: nombre.apellidos,
      clienteDocumento: s.clienteDocumento || '',
      clienteTelefono: s.clienteTelefono || '',
      monto: s.monto,
      plazoDias: s.plazoDias ?? this.diasEntre(s.fechaSeparacion, s.fechaVence),
      moneda: (s.moneda === 'PEN' ? 'PEN' : 'USD'),
      ajena: s.ajena,
      nota: s.nota || '',
      idVendedorAsociado: s.ajena ? null : (s.idVendedorAsociado ?? this.idJefe),
      filas: (s.lotes || []).map(l => ({
        idProyecto: this.loteDe(l.idLote)?.idProyecto ?? null,
        idLote: l.idLote,
        precio: l.precio ?? null,
        inicial: l.inicial ?? null,
        numCuotas: l.numCuotas ?? null,
        areaM2: l.areaM2 ?? null,
        precioM2: l.precioM2 ?? null
      }))
    };
    if (!this.form.filas.length) {
      this.form.filas = [this.filaVacia()];
    }
    this.clienteModalAbierto = false;
    this.intentarVincularClienteLegacy();
    this.modalAbierto = true;
  }

  cerrarModal(): void {
    this.modalAbierto = false;
    this.clienteModalAbierto = false;
    if (this.abiertaDesdeRuta) {
      this.volverALista();
    }
  }

  // ── Cliente: selector + nuevo cliente ─────────────────────────────────────

  get clientesOrdenados(): Cliente[] {
    return [...this.clientes].sort((a, b) =>
      this.etiquetaCliente(a).localeCompare(this.etiquetaCliente(b), 'es', { sensitivity: 'base' }));
  }

  /** Clientes que puede usar la separación según el vendedor asignado. */
  get clientesDisponibles(): Cliente[] {
    const idAsociado = this.idAsociadoParaCliente();
    if (idAsociado == null) {
      return this.clientesOrdenados;
    }
    return this.clientesOrdenados.filter(c => c.idVendedorAsociado === idAsociado);
  }

  etiquetaCliente(c: Cliente): string {
    const nombre = `${c.nombres || ''} ${c.apellidos || ''}`.trim() || 'Sin nombre';
    return c.numDocumento ? `${nombre} — ${c.numDocumento}` : nombre;
  }

  onClienteSeleccionado(idCliente: number | null): void {
    if (idCliente == null) {
      this.form.idCliente = null;
      this.form.clienteNombres = '';
      this.form.clienteApellidos = '';
      this.form.clienteDocumento = '';
      this.form.clienteTelefono = '';
      return;
    }
    const cliente = this.clientes.find(c => c.id === idCliente);
    if (cliente) {
      this.aplicarCliente(cliente);
    }
  }

  private aplicarCliente(c: Cliente): void {
    this.form.idCliente = c.id ?? null;
    this.form.clienteNombres = c.nombres || '';
    this.form.clienteApellidos = c.apellidos || '';
    this.form.clienteDocumento = c.numDocumento || '';
    this.form.clienteTelefono = c.telefono || '';
  }

  /** Para separaciones antiguas: intenta enlazar por documento con un cliente existente. */
  private intentarVincularClienteLegacy(): void {
    if (!this.modalAbierto || this.modoEdicion === false) return;
    if (this.form.idCliente != null || !this.form.clienteDocumento) return;
    const doc = this.form.clienteDocumento.trim();
    const match = this.clientes.find(c => (c.numDocumento || '').trim() === doc);
    if (match) {
      this.form.idCliente = match.id ?? null;
    }
  }

  abrirNuevoCliente(): void {
    this.nuevoCliente = this.clienteVacio();
    this.clienteModalAbierto = true;
  }

  cerrarNuevoCliente(): void {
    if (this.guardandoCliente) return;
    this.clienteModalAbierto = false;
  }

  private clienteVacio(): Cliente {
    return {
      tipoDocumento: 'DNI',
      numDocumento: '',
      nombres: '',
      apellidos: '',
      telefono: '',
      correo: '',
      direccion: '',
      prospecto: false,
      creadoEnSeparacion: true,
      idVendedorAsociado: this.idAsociadoParaCliente()
    };
  }

  private idAsociadoParaCliente(): number | null {
    if (this.esAsociado) return this.idUsuario;
    const asociado = this.form.idVendedorAsociado;
    if (asociado == null) return null;
    if (this.idJefe != null && asociado === this.idJefe) return null;
    return asociado;
  }

  buscarDniCliente(): void {
    if (this.buscandoDniCliente) return;
    const dni = (this.nuevoCliente.numDocumento || '').trim();
    if (!/^\d{8}$/.test(dni)) {
      this.alert.toastWarning('El DNI debe tener 8 dígitos');
      return;
    }
    this.buscandoDniCliente = true;
    this.decolectaService.dni(dni).subscribe({
      next: (data) => {
        this.buscandoDniCliente = false;
        if (data.first_name) this.nuevoCliente.nombres = data.first_name;
        const apellidos = [data.first_last_name, data.second_last_name]
          .filter(Boolean).join(' ');
        if (apellidos) this.nuevoCliente.apellidos = apellidos;
        this.alert.toastSuccess('Datos completados desde RENIEC');
      },
      error: () => {
        this.buscandoDniCliente = false;
        this.alert.toastWarning('No se encontró información para ese DNI');
      }
    });
  }

  guardarNuevoCliente(): void {
    if (this.guardandoCliente) return;
    if (!this.nuevoCliente.nombres?.trim()) {
      this.alert.toastWarning('Los nombres / razón social son obligatorios');
      return;
    }
    const payload: Cliente = {
      ...this.nuevoCliente,
      nombres: this.nuevoCliente.nombres.trim(),
      apellidos: this.nuevoCliente.apellidos?.trim() || undefined,
      numDocumento: this.nuevoCliente.numDocumento?.trim() || '',
      telefono: this.nuevoCliente.telefono?.trim() || undefined,
      creadoEnSeparacion: true,
      idVendedorAsociado: this.idAsociadoParaCliente()
    };
    this.guardandoCliente = true;
    this.clienteService.crear(payload).subscribe({
      next: (creado) => {
        this.guardandoCliente = false;
        const idx = this.clientes.findIndex(c => c.id === creado.id);
        if (idx >= 0) {
          this.clientes[idx] = creado;
        } else {
          this.clientes = [...this.clientes, creado];
        }
        this.clienteModalAbierto = false;
        this.aplicarCliente(creado);
        this.alert.toastSuccess('Cliente registrado y seleccionado');
      },
      error: (err) => {
        this.guardandoCliente = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo registrar el cliente', 'Error');
      }
    });
  }

  // ── Conversión a venta ────────────────────────────────────────────────────

  convertirAVenta(s: Separacion): void {
    this.router.navigate([this.baseVentas()], { queryParams: { separacionId: s.id } });
  }

  private baseVentas(): string {
    const url = this.router.url;
    if (url.startsWith('/secretaria-menu')) return '/secretaria-menu/ventas';
    if (url.startsWith('/vendedor-menu')) return '/vendedor-menu/ventas';
    return '/vendedor/ventas';
  }

  private dividirNombreCompleto(nombre?: string | null): {
    nombres: string;
    apellidos: string;
  } {
    const partes = (nombre || '').trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return { nombres: '', apellidos: '' };
    if (partes.length === 1) return { nombres: partes[0], apellidos: '' };
    if (partes.length === 2) {
      return { nombres: partes[0], apellidos: partes[1] };
    }

    const corte = partes.length - 2;
    return {
      nombres: partes.slice(0, corte).join(' '),
      apellidos: partes.slice(corte).join(' ')
    };
  }

  empresaNombre(idEmpresa?: number): string {
    const e = this.empresas.find(x => x.id === idEmpresa);
    return e ? (e.nombreComercial?.trim() || e.razonSocial) : 'Empresa';
  }

  programaOptions(): SelectOption[] {
    return [...this.proyectos]
      .filter(p => p.id != null && p.estado !== 'INACTIVO')
      .sort((a, b) => {
        const ea = this.empresaNombreProyecto(a.idEmpresa);
        const eb = this.empresaNombreProyecto(b.idEmpresa);
        return ea.localeCompare(eb) || (a.nombre || '').localeCompare(b.nombre || '');
      })
      .map(p => ({
        id: p.id!,
        label: p.nombre,
        sub: this.empresaNombreProyecto(p.idEmpresa),
        keywords: `${p.nombre} ${this.empresaNombreProyecto(p.idEmpresa)}`
      }));
  }

  private empresaNombreProyecto(idEmpresa?: number): string {
    return this.empresaNombre(idEmpresa);
  }

  lotesDeFila(indice: number): Lote[] {
    const fila = this.form.filas[indice];
    if (fila.idProyecto == null) return [];
    const usados = this.form.filas
      .filter((_, i) => i !== indice)
      .map(f => f.idLote)
      .filter((id): id is number => id != null);
    return this.lotes
      .filter(l => l.id != null
        && l.idProyecto === fila.idProyecto
        && l.estado === 'DISPONIBLE'
        && !l.ventaActiva
        && !usados.includes(l.id))
      .sort((a, b) => this.compararLotes(a, b));
  }

  loteOptions(indice: number): SelectOption[] {
    return this.lotesDeFila(indice)
      .map(l => ({
        id: l.id!,
        label: `Mz.${l.manzana} Lt.${l.numero}`,
        sub: l.areaM2 != null ? `${l.areaM2} m²` : undefined,
        keywords: `${l.manzana}-${l.numero} ${l.manzana} ${l.numero} ${l.proyecto} ${this.empresaNombre(l.idEmpresa)}`
      }));
  }

  onProgramaFila(indice: number, valor: number | null): void {
    const fila = this.form.filas[indice];
    fila.idProyecto = valor;
    fila.idLote = null;
    fila.precio = null;
    fila.inicial = null;
    fila.numCuotas = null;
    fila.areaM2 = null;
    fila.precioM2 = null;
  }

  onLoteSeleccionado(indice: number, valor: number | null): void {
    const fila = this.form.filas[indice];
    fila.idLote = valor;
    const lote = this.lotes.find(l => l.id === valor);
    if (!lote) {
      fila.precio = null;
      fila.inicial = null;
      fila.numCuotas = null;
      fila.areaM2 = null;
      fila.precioM2 = null;
      return;
    }
    fila.precio = lote.precio ?? null;
    fila.inicial = lote.inicial ?? null;
    fila.numCuotas = lote.numCuotas ?? null;
    fila.areaM2 = lote.areaM2 ?? null;
    fila.precioM2 = lote.precioM2 ?? null;
  }

  agregarFila(): void {
    const ultima = this.form.filas[this.form.filas.length - 1];
    this.form.filas.push(this.filaVacia(ultima?.idProyecto ?? null));
  }

  quitarFila(indice: number): void {
    this.form.filas.splice(indice, 1);
    if (!this.form.filas.length) {
      this.form.filas.push(this.filaVacia());
    }
  }

  get mostrarDatosCliente(): boolean {
    return this.esAsociado || this.form.idVendedorAsociado != null;
  }

  onVendedorChange(): void {
    if (this.esAsociado) {
      this.form.ajena = false;
      return;
    }
    const externa = this.form.idVendedorAsociado == null;
    this.form.ajena = externa;
    if (externa) {
      this.form.idCliente = null;
      this.form.clienteNombres = '';
      this.form.clienteApellidos = '';
      this.form.clienteDocumento = '';
      this.form.clienteTelefono = '';
      this.form.fechaVence = '';
      this.form.plazoDias = null;
      this.presetSeleccionado = null;
      this.plazoEnMeses = 0;
    } else if (!this.form.fechaVence) {
      this.aplicarPreset(this.presets[0]);
    }

    if (!externa && this.form.idCliente != null
        && !this.clientesDisponibles.some(c => c.id === this.form.idCliente)) {
      // El cliente elegido no pertenece al vendedor asignado: se limpia la selección.
      this.form.idCliente = null;
      this.form.clienteNombres = '';
      this.form.clienteApellidos = '';
      this.form.clienteDocumento = '';
      this.form.clienteTelefono = '';
    }
  }

  presetKey(p: { dias?: number; meses?: number }): string {
    return p.meses ? 'mes' : String(p.dias);
  }

  aplicarPreset(p: { dias?: number; meses?: number; monto: number }): void {
    this.presetSeleccionado = this.presetKey(p);
    this.plazoEnMeses = p.meses ?? 0;
    this.form.plazoDias = p.dias ?? (p.meses ? 30 : null);
    this.form.monto = p.monto;
    this.recalcularVence();
  }

  onPlazoChange(): void {
    this.presetSeleccionado = null;
    this.plazoEnMeses = 0;
    this.recalcularVence();
  }

  /** Recalcula la fecha de vencimiento desde el plazo y la fecha "Desde". */
  recalcularVence(): void {
    const base = this.form.fechaSeparacion;
    if (!base) return;

    if (this.plazoEnMeses > 0) {
      this.form.fechaVence = this.sumarMeses(base, this.plazoEnMeses);
      return;
    }

    const dias = Number(this.form.plazoDias) || 0;
    if (dias > 0) {
      // El día de la separación no se cuenta; empieza al día siguiente.
      this.form.fechaVence = this.sumarDias(base, dias + 1);
    }
  }

  /** Si se edita "Hasta", actualiza el plazo en días. */
  onVenceChange(): void {
    this.presetSeleccionado = null;
    this.plazoEnMeses = 0;
    const dias = this.diasEntre(this.form.fechaSeparacion, this.form.fechaVence);
    if (dias != null && dias > 0) {
      this.form.plazoDias = dias;
    }
  }

  simboloMoneda(): string {
    return this.form.moneda === 'PEN' ? 'S/' : '$';
  }

  get totalPrecio(): number {
    return this.form.filas.reduce((s, f) => s + (Number(f.precio) || 0), 0);
  }

  get totalInicial(): number {
    return this.form.filas.reduce((s, f) => s + (Number(f.inicial) || 0), 0);
  }

  get totalSaldo(): number {
    return Math.max(0, this.totalPrecio - this.totalInicial);
  }

  /** Cuota mensual estimada de una fila: saldo / número de letras. */
  cuotaMensualFila(f: FilaSep): number {
    const n = Number(f.numCuotas) || 0;
    const saldo = (Number(f.precio) || 0) - (Number(f.inicial) || 0);
    return n > 0 && saldo > 0 ? Math.floor(saldo / n) : 0;
  }

  confirmar(): void {
    if (this.guardando) return;
    if (!this.form.ajena && !this.form.fechaVence) {
      this.alert.toastWarning('Indique la fecha de vencimiento');
      return;
    }
    if (this.form.monto == null || this.form.monto < 0) {
      this.alert.toastWarning('Indique el monto de la separación');
      return;
    }

    if (this.mostrarDatosCliente && !this.form.idCliente) {
      const legacyEdicion = this.modoEdicion && this.separacionEditando?.idCliente == null;
      if (!legacyEdicion) {
        this.alert.toastWarning('Seleccione o registre un cliente');
        return;
      }
      if (!this.form.clienteNombres?.trim() || !this.form.clienteApellidos?.trim()) {
        this.alert.toastWarning('Los nombres y apellidos del cliente son obligatorios');
        return;
      }
    }

    const fechaBase = this.form.fechaSeparacion || this.hoy();
    if (!this.form.ajena) {
      if (this.form.fechaVence < fechaBase) {
        this.alert.toastWarning('La fecha de vencimiento no puede ser anterior a la separación');
        return;
      }
      if (this.form.fechaVence > this.sumarDias(fechaBase, 46)) {
        this.alert.toastWarning('La separación no puede superar 1 mes y 15 días');
        return;
      }
    }

    for (const fila of this.form.filas) {
      if (fila.idLote == null) continue;
      if (fila.inicial != null && Number(fila.inicial) < 0) {
        this.alert.toastWarning('La inicial no puede ser negativa');
        return;
      }
      if (fila.precio != null && fila.inicial != null
          && Number(fila.inicial) > Number(fila.precio)) {
        this.alert.toastWarning('La inicial no puede superar el precio del lote');
        return;
      }
      if (fila.numCuotas != null
          && (Number(fila.numCuotas) < 0 || Number(fila.numCuotas) > 170)) {
        this.alert.toastWarning('La cantidad de letras debe estar entre 0 y 170');
        return;
      }
    }

    const clienteNombres = this.mostrarDatosCliente
      ? ([this.form.clienteNombres, this.form.clienteApellidos]
          .filter(v => v && v.trim()).join(' ').trim() || undefined)
      : undefined;
    const clienteDocumento = this.mostrarDatosCliente
      ? (this.form.clienteDocumento?.trim() || undefined) : undefined;
    const clienteTelefono = this.mostrarDatosCliente
      ? (this.form.clienteTelefono?.trim() || undefined) : undefined;

    if (this.modoEdicion && this.separacionEditando) {
      this.guardando = true;
      this.separacionService.editar(this.separacionEditando.id, {
        fechaSeparacion: this.form.fechaSeparacion || this.hoy(),
        fechaVence: this.form.ajena ? undefined : this.form.fechaVence,
        idCliente: this.form.ajena ? null : this.form.idCliente,
        clienteNombres,
        clienteDocumento,
        clienteTelefono,
        monto: Number(this.form.monto),
        plazoDias: this.form.ajena ? undefined : this.form.plazoDias,
        moneda: this.form.moneda,
        nota: this.form.nota?.trim() || undefined,
        ajena: this.form.ajena,
        idVendedorAsociado: this.esAsociado ? undefined : this.form.idVendedorAsociado,
        lotes: this.form.filas
          .filter(f => f.idLote != null)
          .map(f => ({
            idLote: f.idLote!,
            inicial: f.inicial != null ? Number(f.inicial) : undefined,
            numCuotas: f.numCuotas != null ? Number(f.numCuotas) : undefined
          }))
      }).subscribe({
        next: () => {
          this.guardando = false;
          this.modalAbierto = false;
          this.alert.success('Separación actualizada');
          if (this.abiertaDesdeRuta) {
            this.volverALista();
          } else {
            this.cargar();
            this.cargarCatalogos();
          }
        },
        error: (err) => {
          this.guardando = false;
          this.alert.toastError(err?.error?.mensaje || 'No se pudo actualizar la separación', 'Error');
        }
      });
      return;
    }

    const filas = this.form.filas.filter(f => f.idLote != null);
    if (!filas.length) {
      this.alert.toastWarning('Seleccione al menos un lote');
      return;
    }

    this.guardando = true;
    this.separacionService.crear({
      fechaSeparacion: this.form.fechaSeparacion || this.hoy(),
      fechaVence: this.form.ajena ? undefined : this.form.fechaVence,
      idCliente: this.form.ajena ? null : this.form.idCliente,
      clienteNombres,
      clienteDocumento,
      clienteTelefono,
      monto: Number(this.form.monto),
      plazoDias: this.form.ajena ? undefined : this.form.plazoDias,
      moneda: this.form.moneda,
      nota: this.form.nota?.trim() || undefined,
      ajena: this.form.ajena,
      idVendedorAsociado: this.esAsociado ? undefined : this.form.idVendedorAsociado,
      lotes: filas.map(f => ({
        idLote: f.idLote!,
        inicial: f.inicial != null ? Number(f.inicial) : undefined,
        numCuotas: f.numCuotas != null ? Number(f.numCuotas) : undefined
      }))
    }).subscribe({
      next: () => {
        this.guardando = false;
        this.modalAbierto = false;
        this.alert.success('Separación registrada');
        this.cargar();
        this.cargarCatalogos();
      },
      error: (err) => {
        this.guardando = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo registrar la separación', 'Error');
      }
    });
  }

  anular(s: Separacion): void {
    Swal.fire({
      title: 'Anular separación',
      html: `¿Anular el recibo <strong>${s.numero}</strong>?<br>` +
            `<small>Los lotes volverán a estar disponibles.</small>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, anular',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ef4444'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.procesandoId = s.id;
      this.separacionService.anular(s.id).subscribe({
        next: () => {
          this.procesandoId = null;
          this.alert.success('Separación anulada');
          this.cargar();
          this.cargarCatalogos();
        },
        error: (err) => {
          this.procesandoId = null;
          this.alert.toastError(err?.error?.mensaje || 'No se pudo anular la separación', 'Error');
        }
      });
    });
  }

  descargarPdf(s: Separacion): void {
    this.separacionService.pdf(s.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      },
      error: () => this.alert.toastError('No se pudo generar el PDF', 'Error')
    });
  }

  compartirWhatsApp(s: Separacion): void {
    const telefono = this.normalizarTelefono(s.clienteTelefono);
    const url = s.publicToken ? this.separacionService.urlPdfPublico(s.publicToken) : '';
    const texto = `Recibo de separación ${s.numero}\n` +
      `Cliente: ${s.clienteNombres || ''}\n` +
      `Lotes: ${this.etiquetaLotes(s)}\n` +
      `Monto: ${this.formatearMonto(s.monto, s.moneda)}\n` +
      `Vence: ${this.formatearFecha(s.fechaVence)}\n` +
      (url ? `Ver recibo: ${url}` : '');
    const destino = telefono ? `https://wa.me/${telefono}` : 'https://wa.me/';
    window.open(`${destino}?text=${encodeURIComponent(texto)}`, '_blank');
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  navegarSeparacion(aviso: AvisoSeparacion): void {
    this.router.navigate([`${this.baseSeparaciones()}/editar`, aviso.separacion.id]);
  }

  private baseSeparaciones(): string {
    const url = this.router.url;
    if (url.startsWith('/secretaria-menu')) return '/secretaria-menu/separaciones';
    if (url.startsWith('/vendedor-menu')) return '/vendedor-menu/separaciones';
    return '/vendedor/separaciones';
  }

  private volverALista(): void {
    this.abiertaDesdeRuta = false;
    this.router.navigate([this.baseSeparaciones()]);
  }

  programaAbreviado(lote: SeparacionLote): string {
    return this.abreviarPrograma(lote.nombrePrograma || lote.programa || '');
  }

  private abreviarPrograma(nombre: string): string {
    let texto = (nombre || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .trim();

    const prefijos = [
      /^ASOCIACION DE VIVIENDA\s+/,
      /^ASOC\.? DE VIV\.?\s+/,
      /^PROGRAMA DE VIVIENDA\s+/,
      /^PROGRAMA DE VIV\.?\s+/,
      /^PROGRAMA\s+/,
      /^RESIDENCIAL\s+/
    ];
    let anterior: string;
    do {
      anterior = texto;
      for (const prefijo of prefijos) {
        texto = texto.replace(prefijo, '');
      }
    } while (texto !== anterior);

    return texto.trim();
  }

  etiquetaLotes(s: Separacion): string {
    return (s.lotes || [])
      .map(l => `Mz.${l.manzana} Lt.${l.numero} - ${this.programaAbreviado(l)}`)
      .join(', ');
  }

  etiquetaProgramas(s: Separacion): string {
    const programas = [...new Set((s.lotes || [])
      .map(l => (l.programa || '').trim())
      .filter(Boolean))];
    return programas.join(', ');
  }

  puedeEditar(s: Separacion): boolean {
    return this.estaVigente(s);
  }

  etiquetaEstado(s: Separacion): string {
    switch (String(s.estado || '').toUpperCase()) {
      case 'RESERVADA':
      case 'EN_PROCESO': return 'EN PROCESO';
      case 'VENCIDA': return 'VENCIDA';
      case 'CONVERTIDA':
      case 'CONCRETADO':
      case 'FINALIZADO': return 'CONCRETADO';
      case 'ANULADA': return 'ANULADA';
      default: return s.estado || '—';
    }
  }

  claseEstado(s: Separacion): string {
    switch (String(s.estado || '').toUpperCase()) {
      case 'RESERVADA':
      case 'EN_PROCESO': return 'badge-warning';
      case 'VENCIDA': return 'badge-error';
      case 'CONVERTIDA':
      case 'CONCRETADO':
      case 'FINALIZADO': return 'badge-activo';
      default: return 'badge-inactivo';
    }
  }

  formatearMoneda(v?: number | null): string {
    return '$ ' + new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(v || 0);
  }

  simboloDe(moneda?: string | null): string {
    return moneda === 'PEN' ? 'S/' : '$';
  }

  formatearMonto(v?: number | null, moneda?: string | null): string {
    return this.simboloDe(moneda) + ' ' + new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(v || 0);
  }

  vendedorLabel(s: Separacion): string {
    return s.ajena ? 'Vendedor externo' : (s.vendedorNombre || 'Yo (jefe)');
  }

  vendedorInicial(s: Separacion): string {
    const nombre = this.vendedorLabel(s).trim();
    if (!nombre) return '?';
    if (nombre.startsWith('Yo')) return 'J';
    return nombre.charAt(0).toUpperCase();
  }

  sinVencimiento(s: Separacion): boolean {
    return s.ajena || !s.fechaVence;
  }

  plazoLabel(s: Separacion): string {
    const d = s.plazoDias ?? this.diasEntre(s.fechaSeparacion, s.fechaVence);
    return d ? `${d} d` : '';
  }

  formatearFecha(iso?: string | null): string {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  private normalizarTelefono(tel?: string | null): string {
    if (!tel) return '';
    const limpio = tel.replace(/\D/g, '');
    if (!limpio) return '';
    return limpio.length === 9 ? `51${limpio}` : limpio;
  }

  private compararLotes(a: Lote, b: Lote): number {
    const mz = (a.manzana || '').localeCompare(b.manzana || '', undefined, {
      numeric: true,
      sensitivity: 'base'
    });
    if (mz !== 0) return mz;
    return (a.numero || '').localeCompare(b.numero || '', undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  }

  hoy(): string {
    const d = new Date();
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mes}-${dia}`;
  }

  private fechaDesde(dias: number): string {
    return this.sumarDias(this.hoy(), dias);
  }

  private sumarMeses(fecha: string, meses: number): string {
    const d = new Date(fecha + 'T00:00:00');
    const diaOriginal = d.getDate();
    d.setMonth(d.getMonth() + meses);
    if (d.getDate() < diaOriginal) {
      d.setDate(0);
    }
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mes}-${dia}`;
  }

  private sumarDias(fecha: string, dias: number): string {
    const d = new Date(fecha + 'T00:00:00');
    d.setDate(d.getDate() + dias);
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mes}-${dia}`;
  }

  private diasEntre(desde?: string | null, hasta?: string | null): number | null {
    if (!desde || !hasta) return null;
    const a = new Date(desde + 'T00:00:00');
    const b = new Date(hasta + 'T00:00:00');
    const dias = Math.round((b.getTime() - a.getTime()) / 86400000);
    return dias > 0 ? dias : null;
  }

  private filaVacia(idProyecto: number | null = null): FilaSep {
    return {
      idProyecto,
      idLote: null,
      precio: null,
      inicial: null,
      numCuotas: null,
      areaM2: null,
      precioM2: null
    };
  }

  private formVacio(): SeparacionForm {
    return {
      fechaSeparacion: this.hoy(),
      fechaVence: '',
      idCliente: null,
      clienteNombres: '',
      clienteApellidos: '',
      clienteDocumento: '',
      clienteTelefono: '',
      monto: null,
      plazoDias: null,
      moneda: 'USD',
      ajena: false,
      nota: '',
      idVendedorAsociado: null,
      filas: [this.filaVacia()]
    };
  }
}
