import { Component, OnInit, OnDestroy, ViewChild, TemplateRef, ViewContainerRef, ElementRef } from '@angular/core';
import { DomSanitizer, SafeResourceUrl, SafeUrl } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { NzMessageService } from 'ng-zorro-antd/message';
import { combineLatest, Subject } from 'rxjs';
import { finalize, takeUntil } from 'rxjs/operators';
import { EndPointFilesService } from '../../core/apis/end-point-files.service';
import { SideNavMenuService, ApiDepartment } from '../../core/service/sidenav.service';
import { TranslationService } from '../../shared/services/translation.service';
import { NzModalRef, NzModalService } from 'ng-zorro-antd/modal';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { FilesService } from 'src/app/core/service/files.service';
import { NzContextMenuService, NzDropdownMenuComponent } from 'ng-zorro-antd/dropdown';
import { EndPointUsersService } from '../../core/apis/end-point-users.service';
import { UsersService } from 'src/app/core/service/users.service';
import { PreviewUrlCacheService } from 'src/app/core/service/preview-url-cache.service';

// ----------------------------------------------------------------
// Interfaces
// ----------------------------------------------------------------
export interface CategoryCard {
    key: string;
    title: string;
    description: string;
    /** English description from DB (subcategories.description_en). */
    descriptionEn?: string;
    /** i18n key used when there is no description in DB; {{name}} is replaced with the title. */
    descriptionKey?: string;
    logo?: string | null;
    icon: string;
    color: string;
    bgColor: string;
    nodeId?: number;
    id?: number;
}

export interface FolderItem {
    id: number;
    name: string;
    count: number;
    favorite: boolean;
    parentId: number | null;
    brand?: string;
    entityId?: number | null;
    subcategoryId?: number | null;
    s3Key?: string;
}

export interface FileItem {
    id: number;
    name: string;
    description: string;
    type: string;
    size: string;
    uploaded_at: string;
    uploaded_by: string;
    brand: string;
    category: string;
    downloads: number;
    favorite: boolean;
    folderId: number | null;
    url?: string;
    s3Key?: string;
    tags?: string[];
}

export interface BreadcrumbItem {
    label: string;
    folderId: number | null;
    crumbType?: 'department' | 'entity' | 'subcategory' | 'folder';
    entityId?: number | null;
    subcategoryId?: number | null;
    departmentId?: number | null;
}

interface DepartmentEntityItem {
    id: number;
    name: string;
    logo?: string | null;
    parent_entity_id: number | null;
}

interface SubcategoryItem {
    id?: number;
    name?: string;
    description?: string;
    description_en?: string | null;
    icon_url?: string | null;
    department_id?: number;
    created_at?: string;
}

interface SubcategoriesApiResponse {
    status: number;
    message: string;
    data: SubcategoryItem[];
}

interface BrandInfoItem {
    id?: number;
    name?: string;
    brand_name?: string;
    title?: string;
    logo?: string | null;
    logo_url?: string | null;
    description?: string;
    [key: string]: any;
}

interface FolderTreeNode {
    id: number;
    name: string;
    fullPath: string;
    s3Key?: string;
    folders: FolderTreeNode[];
    files: FileItem[];
}

// ----------------------------------------------------------------
// Component
// ----------------------------------------------------------------
@Component({
    selector: 'app-category-view',
    templateUrl: './category-view.component.html',
    styleUrls: ['./category-view.component.scss'],
    standalone: false
})
export class CategoryViewComponent implements OnInit, OnDestroy {
    readonly MAX_TAGS = 10;

    private destroy$ = new Subject<void>();

    viewMode: 'categories' | 'files' | 'favorites' = 'categories';
    fileViewMode: 'grid' | 'list' = 'grid';

    activeBrand = '';
    activeBrandId: number | null = null;
    activeSection = '';
    activeSubcategory = '';
    activeSectionId: number | null = null;
    activeSubcategoryId: number | null = null;
    departmentId: number | null = null;
    pendingSelectContentId: number | null = null;
    pendingOpenFolderId: number | null = null;

    userData: any = null;
    private readonly ROLE_ADMIN = 1;
    private readonly ROLE_HEAD_COMERCIAL = 2;
    private readonly ROLE_PROVEEDOR = 3;

    /** Subir, editar, renombrar, mover y eliminar contenido es solo para Admin (lo valida también el backend). */
    get isAdmin(): boolean {
        return Number(this.userData?.role_id) === this.ROLE_ADMIN;
    }

    activeEntityTrail: string[] = [];

    categoryCards: CategoryCard[] = [];
    departmentEntities: DepartmentEntityItem[] = [];
    currentEntityId: number | null = null;
    currentDepartmentSubcategories: SubcategoryItem[] = [];
    brandInfo: BrandInfoItem | null = null;
    modalRef!: NzModalRef;
    uploadMaterialFile: File | null = null;
    uploadMaterialTitle = '';
    uploadMaterialDescription = '';
    uploadMaterialTags: string[] = [];
    uploadMaterialTagInput = '';
    currentBreadcrumbPath = '';

    private menuDepartments: ApiDepartment[] = [];

    // File manager state
    searchQuery = '';
    selectedFile: FileItem | null = null;
    currentFolderId: number | null = null;
    fileManagerFolderTrail: BreadcrumbItem[] = [];
    breadcrumbs: BreadcrumbItem[] = [];
    filteredFolders: FolderItem[] = [];
    filteredFiles: FileItem[] = [];
    allFolders: FolderItem[] = [];
    allFiles: FileItem[] = [];
    private folderTreeRoot: FolderTreeNode | null = null;
    private currentTreePath: string[] = [];

    // ── Favorites state ──────────────────────────────────────────────
    favoritesLoading = false;
    favoritesSearchQuery = '';
    allFavFolders: FolderItem[] = [];
    allFavFiles: FileItem[] = [];
    filteredFavFolders: FolderItem[] = [];
    filteredFavFiles: FileItem[] = [];

    uploadForm!: FormGroup;
    file!: File;
    selectedContextItem: FileItem | FolderItem | null = null;
    selectedContextType: 'file' | 'folder' | null = null;
    renamingFileId: number | null = null;
    renamingFileName = '';
    renamingFolderId: number | null = null;
    renamingFolderName = '';
    previewModalUrl: SafeResourceUrl | null = null;
    previewModalVideoUrl: SafeUrl | null = null;
    previewModalType: 'pdf' | 'video' | 'image' | null = null;
    previewModalImageUrl: SafeUrl | null = null;
    isUploading = false;

    // ── Move modal state ──────────────────────────────────────────────
    moveContextItem: (FileItem | FolderItem) | null = null;
    moveItemIsFolder = false;
    moveModalRef!: NzModalRef;
    moveBreadcrumbs: { name: string; node: FolderTreeNode | null; subcategoryId: number | null }[] = [];
    moveCurrentNode: FolderTreeNode | null = null;
    moveCurrentSubcategoryId: number | null = null;
    moveAvailableFolders: FolderItem[] = [];
    moveAvailableSubcategories: SubcategoryItem[] = [];
    moveSelectedFolderId: number | null = null;
    moveSelectedFolderNode: FolderTreeNode | null = null;
    moveSelectedSubcategoryId: number | null = null;
    moveLoadingFolders = false;
    isMoving = false;

    isEditingContent = false;
    editContentForm!: FormGroup;

    @ViewChild('tplContent', { static: true }) tplContent!: TemplateRef<any>;
    @ViewChild('tplFooter', { static: true }) tplFooter!: TemplateRef<any>;
    @ViewChild('fileInputRef') fileInputRef?: ElementRef<HTMLInputElement>;
    @ViewChild('previewModalTpl', { static: true }) previewModalTpl!: TemplateRef<any>;
    @ViewChild('moveTpl', { static: true }) moveTpl!: TemplateRef<any>;
    @ViewChild('moveFooterTpl', { static: true }) moveFooterTpl!: TemplateRef<any>;

    constructor(
        private message: NzMessageService,
        private route: ActivatedRoute,
        private router: Router,
        private endPointFilesService: EndPointFilesService,
        private sideNavMenuService: SideNavMenuService,
        private modal: NzModalService,
        private viewContainerRef: ViewContainerRef,
        private fb: FormBuilder,
        private service: FilesService,
        private nzContextMenuService: NzContextMenuService,
        private endPointUsersService: EndPointUsersService,
        private sanitizer: DomSanitizer,
        private usersService: UsersService,
        private previewCache: PreviewUrlCacheService,
        private translationService: TranslationService,
    ) { }

    ngOnInit(): void {
        combineLatest([
            this.sideNavMenuService.getDepartments(),
            this.route.queryParamMap,
            this.usersService.getUser()
        ])
            .pipe(takeUntil(this.destroy$))
            .subscribe({
                next: ([departments, params, user]) => {
                    this.userData = user;
                    this.menuDepartments = departments;
                    this.activeBrandId = this.parseNumberParam(params.get('brandId'));
                    this.departmentId = this.parseNumberParam(params.get('departmentId'));
                    this.activeSubcategoryId = this.parseNumberParam(params.get('subcategoryId'));
                    this.activeBrand = params.get('brand') || '';
                    this.activeSubcategory = params.get('subcategory') || '';
                    const contentId = this.parseNumberParam(params.get('contentId'));
                    if (contentId) {
                        this.pendingSelectContentId = contentId;
                    }

                    const folderId = this.parseNumberParam(params.get('folderId'));
                    if (folderId) {
                        this.pendingOpenFolderId = folderId;
                    }
                    this.activeEntityTrail = [];

                    if (params.get('favorites') === 'true') {
                        this.enterFavoritesMode();
                        return;
                    }

                    if (!this.canAccessBrand(this.activeBrandId)) {
                        this.message.warning('No tienes acceso a esta marca.');
                        this.router.navigate(['/welcome']);
                        return;
                    }

                    if (this.departmentId) {
                        this.enterDepartmentMode();
                    } else if (this.activeBrandId) {
                        this.loadBrandInfo(this.activeBrandId, () => {
                            if (this.activeSubcategoryId) {
                                this.enterFileManager();
                            } else {
                                this.enterCategoryMode();
                            }
                        });
                    } else {
                        this.brandInfo = null;
                        if (this.activeSubcategoryId) {
                            this.enterFileManager();
                        } else {
                            this.enterCategoryMode();
                        }
                    }

                    this.ensureSubcategoryContextForBreadcrumb();
                },
                error: () => {
                    this.message.warning('No se pudo cargar la estructura del menú.');
                }
            });

        this.uploadForm = this.fb.group({
            type: ['file'],
            title: ['', Validators.required],
            description: [''],
            tags: [[]]
        });

        this.editContentForm = this.fb.group({
            title: ['', Validators.required],
            description: [''],
            tags: [[]]
        });
    }

    // ----------------------------------------------------------------
    // Control de acceso por rol y marcas
    // ----------------------------------------------------------------
    canAccessBrand(brandId: number | null): boolean {
        if (!this.userData || !brandId) return true;

        const roleId: number = this.userData.role_id;
        if (roleId === this.ROLE_ADMIN || roleId === this.ROLE_HEAD_COMERCIAL) return true;

        if (roleId === this.ROLE_PROVEEDOR) {
            const brands: any[] = this.userData.brands ?? [];
            return brands.some((b: any) => Number(b?.id) === brandId);
        }

        return false;
    }

    ngOnDestroy(): void {
        this.destroy$.next();
        this.destroy$.complete();
    }

    // ================================================================
    // FAVORITES MODE
    // ================================================================
    enterFavoritesMode(): void {
        this.viewMode = 'favorites';
        this.selectedFile = null;
        this.favoritesSearchQuery = '';
        this.breadcrumbs = [{ label: '⭐ Favoritos', folderId: null }];
        this.loadFavorites();
    }

    private loadFavorites(): void {
        this.favoritesLoading = true;
        this.allFavFolders = [];
        this.allFavFiles = [];
        this.filteredFavFolders = [];
        this.filteredFavFiles = [];

        this.endPointFilesService.getFavorites().subscribe({
            next: (resp: any) => {
                const items: any[] = Array.isArray(resp?.data)
                    ? resp.data
                    : Array.isArray(resp?.items)
                        ? resp.items
                        : Array.isArray(resp)
                            ? resp
                            : [];

                this.allFavFolders = items
                    .filter((item: any) => (item?.file_type || '').toLowerCase() === 'folder')
                    .map((item: any): FolderItem => ({
                        id: Number(item.id),
                        name: (item.title || item.name || 'Carpeta').toString(),
                        count: 0,
                        favorite: true,
                        parentId: item.folder_id ?? null,
                        entityId: item.entity_id ?? null,
                        subcategoryId: item.subcategory_id ?? null,
                    }));

                this.allFavFiles = items
                    .filter((item: any) => (item?.file_type || '').toLowerCase() !== 'folder')
                    .map((item: any) => this.toFavFileItem(item));

                this.filteredFavFolders = [...this.allFavFolders];
                this.filteredFavFiles = [...this.allFavFiles];
                // ← ELIMINADO: this.loadImagePreviews(this.filteredFavFiles)
                // Las previews se cargan lazy desde el template con appLazyPreview
                this.favoritesLoading = false;
            },
            error: () => {
                this.message.warning('No se pudieron cargar los favoritos.');
                this.favoritesLoading = false;
            }
        });
    }

    private toFavFileItem(item: any): FileItem {
        const rawType = (
            item?.file_type || item?.extension || item?.type ||
            item?.mime_type || item?.mimetype || ''
        ).toString().trim();

        const type = rawType.includes('/')
            ? rawType.split('/').pop()!.toLowerCase()
            : rawType.replace('.', '').toLowerCase() || 'file';

        const size = item?.file_size_bytes
            ? (item.file_size_bytes / (1024 * 1024)).toFixed(2) + ' MB'
            : item?.file_size
                ? item.file_size.toString()
                : '—';

        const name = (
            item?.title || item?.name || item?.file_name ||
            item?.filename || item?.hidden_file || 'Archivo'
        ).toString().trim();

        const brand = (
            item?.brand || item?.brand_name ||
            item?.entity?.name || item?.entity_name ||
            this.getBrandDisplayName() || this.activeBrand || 'N/A'
        ).toString();

        const category = (
            item?.category || item?.subcategory ||
            item?.subcategory_name || this.activeSubcategory || '—'
        ).toString();

        return {
            id: Number(item?.id) || Math.floor(Math.random() * 1e9),
            name,
            description: (item?.description || '').toString(),
            type,
            size,
            uploaded_at: (item?.uploaded_at || item?.created_at || new Date().toISOString()).toString(),
            uploaded_by: (item?.uploaded_by || item?.user_name || item?.owner || 'N/A').toString(),
            brand,
            category,
            downloads: Number(item?.downloads || item?.download_count || 0),
            favorite: true,
            folderId: item?.folder_id ?? null,
            url: (item?.url || item?.file_url || item?.download_url || item?.preview_url || '').toString() || undefined,
            s3Key: (item?.s3_key || item?.key || '').toString() || undefined,
            tags: Array.isArray(item?.tags)
                ? item.tags
                : typeof item?.tags === 'string'
                    ? item.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
                    : [],

        };
    }

    applyFavoritesSearch(): void {
        const q = this.favoritesSearchQuery.trim().toLowerCase();
        if (!q) {
            this.filteredFavFolders = [...this.allFavFolders];
            this.filteredFavFiles = [...this.allFavFiles];
            return;
        }
        this.filteredFavFolders = this.allFavFolders.filter(f =>
            f.name.toLowerCase().includes(q)
        );
        this.filteredFavFiles = this.allFavFiles.filter(f =>
            f.name.toLowerCase().includes(q) ||
            f.type.toLowerCase().includes(q) ||
            f.brand.toLowerCase().includes(q)
        );
    }

    openFavoriteFolder(folder: FolderItem): void {
        const queryParams: any = {
            brandId: folder.entityId || this.activeBrandId,
            subcategoryId: folder.subcategoryId,
            folderId: folder.id,
        };
        this.router.navigate(['/pages/category-view'], { queryParams });
    }

    removeFolderFromFavorites(folder: FolderItem): void {
        this.endPointFilesService.toggleFavorite(folder.id).subscribe({
            next: () => {
                this.allFavFolders = this.allFavFolders.filter(f => f.id !== folder.id);
                this.applyFavoritesSearch();
                const inAll = this.allFolders.find(f => f.id === folder.id);
                if (inAll) inAll.favorite = false;
                this.message.success(`"${folder.name}" eliminado de favoritos`);
            },
            error: () => this.message.error('No se pudo actualizar favoritos.')
        });
    }

    removeFileFromFavorites(file: FileItem): void {
        this.endPointFilesService.toggleFavorite(file.id).subscribe({
            next: () => {
                this.allFavFiles = this.allFavFiles.filter(f => f.id !== file.id);
                this.applyFavoritesSearch();
                const inAll = this.allFiles.find(f => f.id === file.id);
                if (inAll) inAll.favorite = false;
                if (this.selectedFile?.id === file.id) this.selectedFile = null;
                this.message.success(`"${file.name}" eliminado de favoritos`);
            },
            error: () => this.message.error('No se pudo actualizar favoritos.')
        });
    }

    removeFavFile(file: FileItem): void {
        this.removeFileFromFavorites(file);
    }

    removeFavFolder(folder: FolderItem): void {
        this.endPointFilesService.toggleFavorite(folder.id).subscribe({
            next: () => {
                this.allFavFolders = this.allFavFolders.filter(f => f.id !== folder.id);
                this.filteredFavFolders = this.filteredFavFolders.filter(f => f.id !== folder.id);
                const inAll = this.allFolders.find(f => f.id === folder.id);
                if (inAll) inAll.favorite = false;
                this.message.success(`"${folder.name}" eliminado de favoritos`);
            },
            error: () => this.message.error('No se pudo actualizar favoritos.')
        });
    }

    // ================================================================
    // MODE SWITCHING
    // ================================================================
    private enterCategoryMode(): void {
        this.viewMode = 'categories';
        this.currentEntityId = null;
        const departmentLabel = this.getCurrentDepartmentName();
        const departmentId = this.getCurrentDepartmentId();

        this.activeEntityTrail = this.buildEntityTrail(this.activeBrandId);
        const entityCrumbItems = this.buildEntityCrumbItems(this.activeBrandId);

        this.breadcrumbs = [
            ...(departmentLabel ? [{ label: departmentLabel, folderId: null, crumbType: 'department' as const, departmentId }] : []),
            ...entityCrumbItems,
        ];
        this.loadCategoriesFromDepartmentHierarchy();
    }

    private loadCategoriesFromDepartmentHierarchy(): void {
        const departmentId = this.getCurrentDepartmentId();

        if (!departmentId) {
            this.categoryCards = [];
            this.allFolders = [];
            return;
        }

        const deptFromMenu = this.menuDepartments.find(d => d.department_id === departmentId);
        const entities: DepartmentEntityItem[] = deptFromMenu
            ? deptFromMenu.entities.map(e => ({
                id: e.id,
                name: e.name,
                logo: e.logo,
                parent_entity_id: e.parent_entity_id
            }))
            : [];

        this.departmentEntities = entities;
        this.allFolders = this.mapEntitiesToFolders(entities);

        this.endPointFilesService.getSubcategoriesByDepartment(departmentId).subscribe({
            next: (resp: SubcategoriesApiResponse) => {
                const subcategories: SubcategoryItem[] = Array.isArray(resp?.data) ? resp.data : [];
                this.currentDepartmentSubcategories = subcategories;

                const brandEntity = this.activeBrandId
                    ? entities.find(e => e.id === this.activeBrandId) || null
                    : this.findEntityByName(entities, this.activeBrand);

                if (!this.activeSection && !this.activeSubcategory && !this.activeSectionId && !this.activeSubcategoryId) {
                    if (brandEntity) {
                        this.currentEntityId = brandEntity.id;
                        this.categoryCards = this.filterCardsByAccess(this.buildCardsForEntityLevel(brandEntity.id, entities, subcategories));
                    } else {
                        this.categoryCards = this.mapSubcategoriesToCards(subcategories);
                    }
                    return;
                }

                if (!brandEntity) {
                    this.categoryCards = this.mapSubcategoriesToCards(subcategories);
                    return;
                }

                this.currentEntityId = brandEntity.id;

                const sectionEntity = this.activeSectionId
                    ? entities.find(e => e.id === this.activeSectionId) || null
                    : (this.activeSection ? this.findEntityByName(entities, this.activeSection) : null);

                if (sectionEntity) {
                    this.currentEntityId = sectionEntity.id;
                    this.categoryCards = this.mapSubcategoriesToCards(subcategories);
                    return;
                }

                this.categoryCards = this.filterCardsByAccess(this.buildCardsForEntityLevel(brandEntity.id, entities, subcategories));
            },
            error: () => {
                this.categoryCards = [];
                this.currentDepartmentSubcategories = [];
                this.message.warning('No se pudieron cargar las categorías.');
            }
        });
    }

    private getDepartmentIdByBrand(brand: string): number | null {
        if (!brand || !this.menuDepartments.length) return null;
        const normalized = this.normalizeText(brand);
        const found = this.menuDepartments.find(dept =>
            dept.entities.some(entity => this.normalizeText(entity.name) === normalized)
        );
        return found ? found.department_id : null;
    }

    private getCurrentDepartmentId(): number | null {
        if (!this.menuDepartments.length) return null;

        if (this.activeBrandId) {
            const foundByEntityId = this.menuDepartments.find(dept =>
                dept.entities.some(entity => entity.id === this.activeBrandId)
            );
            if (foundByEntityId) return foundByEntityId.department_id;
        }

        return this.getDepartmentIdByBrand(this.activeBrand);
    }

    // ----------------------------------------------------------------
    // Card builders
    // ----------------------------------------------------------------
    private filterCardsByAccess(cards: CategoryCard[]): CategoryCard[] {
        if (!this.userData) return cards;

        const roleId: number = this.userData.role_id;
        if (roleId === this.ROLE_ADMIN || roleId === this.ROLE_HEAD_COMERCIAL) return cards;

        if (roleId === this.ROLE_PROVEEDOR) {
            const assignedIds = new Set<number>(
                (this.userData.brands ?? []).map((b: any) => Number(b?.id))
            );
            return cards.filter(card => {
                if (!card.nodeId) return true;
                return assignedIds.has(card.nodeId);
            });
        }

        return cards;
    }

    private buildCardsForEntityLevel(entityId: number, entities: DepartmentEntityItem[], subcategories: SubcategoryItem[]): CategoryCard[] {
        const children = entities.filter(e => e.parent_entity_id === entityId);
        return children.length > 0
            ? children.map((child, index) => this.toEntityCard(child, index))
            : this.mapSubcategoriesToCards(subcategories);
    }

    private toEntityCard(entity: DepartmentEntityItem, index: number): CategoryCard {
        const style = this.getPaletteStyle(index);
        return {
            key: entity.name.toUpperCase(),
            title: entity.name,
            description: '',
            descriptionKey: 'CATEGORY_VIEW.CATEGORY.ENTITY_DESC',
            logo: entity.logo || null,
            icon: style.icon,
            color: style.color,
            bgColor: style.bgColor,
            nodeId: entity.id
        };
    }

    private mapEntitiesToFolders(entities: DepartmentEntityItem[]): FolderItem[] {
        const childrenCountByParent = entities.reduce<Record<number, number>>((acc, entity) => {
            if (entity.parent_entity_id !== null) {
                acc[entity.parent_entity_id] = (acc[entity.parent_entity_id] || 0) + 1;
            }
            return acc;
        }, {});

        return entities.map(entity => ({
            id: entity.id,
            name: entity.name,
            count: childrenCountByParent[entity.id] || 0,
            favorite: false,
            parentId: entity.parent_entity_id,
            brand: entity.parent_entity_id === null ? entity.name : undefined
        }));
    }

    private mapSubcategoriesToCards(items: SubcategoryItem[]): CategoryCard[] {
        return items
            .map((item, index) => {
                const name = (item?.name || '').trim();
                if (!name) return null;
                const style = this.getPaletteStyle(index);
                return {
                    key: name.toUpperCase(),
                    title: name,
                    description: (item?.description || '').trim(),
                    descriptionEn: (item?.description_en || '').trim(),
                    descriptionKey: 'CATEGORY_VIEW.CATEGORY.SUBCATEGORY_DESC',
                    icon: style.icon,
                    color: style.color,
                    bgColor: style.bgColor,
                    id: item?.id
                } as CategoryCard;
            })
            .filter((v): v is CategoryCard => !!v);
    }

    openCategory(card: CategoryCard): void {
        if (this.departmentId && card.nodeId) {
            const children = this.departmentEntities.filter(e => e.parent_entity_id === card.nodeId);

            if (children.length > 0) {
                this.currentEntityId = card.nodeId;
                this.activeEntityTrail = [...this.activeEntityTrail, card.title];
                this.breadcrumbs = [...this.breadcrumbs, {
                    label: card.title, folderId: null, crumbType: 'entity', entityId: card.nodeId
                }];
                this.categoryCards = this.filterCardsByAccess(children.map((child, index) => this.toEntityCard(child, index)));
                return;
            }

            this.router.navigate([], { relativeTo: this.route, queryParams: { brandId: card.nodeId } });
            return;
        }

        if (this.viewMode === 'categories' && card.nodeId) {
            const children = this.departmentEntities.filter(e => e.parent_entity_id === card.nodeId);
            this.currentEntityId = card.nodeId;
            this.activeEntityTrail = [...this.activeEntityTrail, card.title];
            this.breadcrumbs = [...this.breadcrumbs, {
                label: card.title, folderId: null, crumbType: 'entity', entityId: card.nodeId
            }];

            if (children.length > 0) {
                this.categoryCards = this.filterCardsByAccess(children.map((child, index) => this.toEntityCard(child, index)));
                return;
            }

            const subcategoryCards = this.mapSubcategoriesToCards(this.currentDepartmentSubcategories);
            if (subcategoryCards.length > 0) {
                this.categoryCards = subcategoryCards;
                return;
            }
        }

        this.router.navigate([], {
            relativeTo: this.route,
            queryParams: {
                brandId: this.currentEntityId || this.activeBrandId || this.getDepartmentIdByBrand(this.activeBrand),
                subcategoryId: card.id || null
            },
        });
    }

    // ----------------------------------------------------------------
    // File manager navigation
    // ----------------------------------------------------------------
    private enterFileManager(): void {
        this.viewMode = 'files';
        this.currentFolderId = null;
        this.currentTreePath = [];
        this.fileManagerFolderTrail = [];
        this.searchQuery = '';
        this.selectedFile = null;

        if (!this.departmentEntities.length && this.activeBrandId) {
            const deptId = this.getCurrentDepartmentId();
            const deptFromMenu = deptId ? this.menuDepartments.find(d => d.department_id === deptId) : null;
            if (deptFromMenu) {
                this.departmentEntities = deptFromMenu.entities.map(e => ({
                    id: e.id, name: e.name, logo: e.logo, parent_entity_id: e.parent_entity_id
                }));
            }
        }

        this.activeEntityTrail = this.buildEntityTrail(this.activeBrandId);
        this.rebuildFileManagerBreadcrumb();

        if (!this.allFavFolders.length && !this.allFavFiles.length) {
            this.endPointFilesService.getFavorites().subscribe({
                next: (resp: any) => {
                    const items: any[] = Array.isArray(resp?.data)
                        ? resp.data
                        : Array.isArray(resp?.items)
                            ? resp.items
                            : Array.isArray(resp)
                                ? resp
                                : [];

                    this.allFavFolders = items
                        .filter((item: any) => (item?.file_type || '').toLowerCase() === 'folder')
                        .map((item: any): FolderItem => ({
                            id: Number(item.id),
                            name: (item.title || item.name || 'Carpeta').toString(),
                            count: 0,
                            favorite: true,
                            parentId: item.folder_id ?? null,
                        }));

                    this.allFavFiles = items
                        .filter((item: any) => (item?.file_type || '').toLowerCase() !== 'folder')
                        .map((item: any) => this.toFavFileItem(item));

                    // Solo re-renderizar para actualizar íconos de favorito,
                    // nunca si hay navegación pendiente en curso
                    if (!this.pendingSelectContentId && !this.pendingOpenFolderId) {
                        this.renderCurrentTreeLevel();
                    }
                },
                error: () => { }
            });
        }

        this.loadFilesBySubcategory();
    }

    loadCurrentLevel(): void {
        if (this.activeSubcategoryId) return;

        this.selectedFile = null;

        let folders = this.allFolders.filter(f => f.parentId === this.currentFolderId);
        let files = this.allFiles.filter(f => f.folderId === this.currentFolderId);

        if (this.currentFolderId === null) {
            if (this.activeBrand) {
                folders = folders.filter(f => f.brand?.toUpperCase() === this.activeBrand.toUpperCase());
                files = files.filter(f => f.brand?.toUpperCase() === this.activeBrand.toUpperCase());
            }
            if (this.activeSection) {
                files = files.filter(f => f.category?.toUpperCase() === this.activeSection.toUpperCase());
            }
        }

        this.filteredFolders = folders;
        this.filteredFiles = files;
        // ← ELIMINADO: this.loadImagePreviews(this.filteredFiles)
    }

    openFolder(folder: FolderItem): void {
        this.currentFolderId = folder.id;
        this.fileManagerFolderTrail = [...this.fileManagerFolderTrail, { label: folder.name, folderId: folder.id }];
        this.searchQuery = '';

        if (this.activeSubcategoryId && this.folderTreeRoot) {
            this.currentTreePath = [...this.currentTreePath, folder.name];
            this.renderCurrentTreeLevel();
            return;
        }

        if (this.activeSubcategoryId) {
            this.refreshBreadcrumbs();
            this.loadFilesBySubcategory(folder.id);
            return;
        }

        this.refreshBreadcrumbs();
        this.loadCurrentLevel();
    }

    navigateToBreadcrumb(crumb: BreadcrumbItem, index: number): void {
        if (crumb.crumbType === 'department' || index === 0 && this.departmentId) {
            this.router.navigate([], {
                relativeTo: this.route,
                queryParams: { departmentId: crumb.departmentId ?? this.departmentId },
            });
            return;
        }

        if (crumb.crumbType === 'entity' && crumb.entityId != null) {
            const targetEntityId = crumb.entityId;
            this.breadcrumbs = this.breadcrumbs.slice(0, index + 1);
            this.activeEntityTrail = this.breadcrumbs.filter(b => b.crumbType === 'entity').map(b => b.label);
            this.fileManagerFolderTrail = [];
            this.currentFolderId = null;
            this.currentTreePath = [];
            this.searchQuery = '';
            this.selectedFile = null;
            this.viewMode = 'categories';
            this.currentEntityId = targetEntityId;

            const children = this.departmentEntities.filter(e => e.parent_entity_id === targetEntityId);
            if (children.length > 0) {
                this.categoryCards = this.filterCardsByAccess(children.map((child, i) => this.toEntityCard(child, i)));
            } else {
                this.categoryCards = this.mapSubcategoriesToCards(this.currentDepartmentSubcategories);
            }
            return;
        }

        if (crumb.crumbType === 'subcategory') {
            this.fileManagerFolderTrail = [];
            this.currentFolderId = null;
            this.currentTreePath = [];
            this.searchQuery = '';
            this.selectedFile = null;
            this.refreshBreadcrumbs();

            if (this.activeSubcategoryId && this.folderTreeRoot) {
                this.renderCurrentTreeLevel();
            } else if (this.activeSubcategoryId) {
                this.loadFilesBySubcategory();
            } else {
                this.loadCurrentLevel();
            }
            return;
        }

        const baseCount = this.getBaseBreadcrumbCount();
        const folderTrailIndex = index - baseCount;

        if (folderTrailIndex >= 0) {
            this.fileManagerFolderTrail = this.fileManagerFolderTrail.slice(0, folderTrailIndex + 1);
            this.currentTreePath = this.fileManagerFolderTrail.map(b => b.label);
            this.currentFolderId = this.fileManagerFolderTrail.length
                ? this.fileManagerFolderTrail[this.fileManagerFolderTrail.length - 1].folderId
                : null;
            this.searchQuery = '';
            this.refreshBreadcrumbs();

            if (this.activeSubcategoryId && this.folderTreeRoot) {
                this.renderCurrentTreeLevel();
            } else if (this.activeSubcategoryId) {
                this.loadFilesBySubcategory(this.currentFolderId);
            } else {
                this.loadCurrentLevel();
            }
            return;
        }

        if (index === 0) {
            if (this.departmentId) {
                this.router.navigate([], { relativeTo: this.route, queryParams: { departmentId: this.departmentId } });
            } else {
                this.router.navigate([], {
                    relativeTo: this.route,
                    queryParams: { brandId: this.activeBrandId || this.getDepartmentIdByBrand(this.activeBrand) },
                });
            }
        }
    }

    // ----------------------------------------------------------------
    // Search
    // ----------------------------------------------------------------
    applySearch(): void {
        const q = this.searchQuery.trim().toLowerCase();
        if (!q) {
            this.filteredFolders = [...this.allFolders];
            this.filteredFiles = [...this.allFiles];
            return;
        }
        this.filteredFolders = this.allFolders.filter(f => f.name.toLowerCase().includes(q));
        this.filteredFiles = this.allFiles.filter(f =>
            f.name.toLowerCase().includes(q) ||
            f.type.toLowerCase().includes(q) ||
            f.brand.toLowerCase().includes(q)
        );
    }

    private renderCurrentTreeLevel(): void {
        if (!this.folderTreeRoot) {
            this.allFolders = [];
            this.filteredFolders = [];
            this.allFiles = [];
            this.filteredFiles = [];
            return;
        }
        console.log('Renderizando nivel del árbol:', this.folderTreeRoot);
        let node: FolderTreeNode | null = this.folderTreeRoot;
        for (const segment of this.currentTreePath) {
            node = node.folders.find(f => f.name === segment) || null;
            if (!node) break;
        }

        if (!node) {
            this.allFolders = [];
            this.filteredFolders = [];
            this.allFiles = [];
            this.filteredFiles = [];
            return;
        }

        const folders: FolderItem[] = node.folders.map((folderNode) => ({
            id: folderNode.id,
            name: folderNode.name,
            count: folderNode.files.length + folderNode.folders.length,
            favorite: this.allFavFolders.some(f => f.id === folderNode.id),
            parentId: this.currentFolderId,
            brand: (this.activeBrand || this.getBrandDisplayName() || '').toString() || undefined,
            s3Key: folderNode.s3Key || folderNode.fullPath || undefined
        }));

        this.allFolders = folders;
        this.filteredFolders = folders;
        this.allFiles = [...node.files];
        this.filteredFiles = [...node.files];
        this.loadVisibleImagePreviews();
        // ← ELIMINADO: this.loadImagePreviews(this.filteredFiles)
        // Las previews se cargan lazy desde el template con appLazyPreview

        // Solo limpiar selectedFile si el archivo ya no está en este nivel
        if (this.selectedFile && !node.files.some(f => f.id === this.selectedFile!.id)) {
            this.selectedFile = null;
        }

        this.fileManagerFolderTrail = this.currentTreePath.map((segment, idx) => ({
            label: segment,
            folderId: idx + 1
        }));
        this.refreshBreadcrumbs();

        // ── Abrir carpeta pendiente (viene de favoritos) ─────────────────
        if (this.pendingOpenFolderId) {
            const target = folders.find(f => f.id === this.pendingOpenFolderId);
            if (target) {
                this.pendingOpenFolderId = null;
                this.openFolder(target);
                return;
            }
        }

        // ── Seleccionar archivo pendiente (viene de notificaciones) ──────
        if (this.pendingSelectContentId) {
            const pendingId = this.pendingSelectContentId;
            this.pendingSelectContentId = null; // ← limpiar ANTES de llamar resolve
            if (!this.resolvePendingContentInTree(pendingId)) {
                // no se encontró, no hacer nada más
            }
            return;
        }
    }

    // ----------------------------------------------------------------
    // File actions
    // ----------------------------------------------------------------
    selectFile(file: FileItem): void {
        this.selectedFile = this.selectedFile?.id === file.id ? null : file;

        if (!this.selectedFile?.id) return;

        const current = this.selectedFile;

        // Solo pedir la URL si no la tiene y es imagen — PDFs y videos se cargan solo al previsualizar
        if (!current.url && !this.isVideoType(current.type) && !this.isPdfType(current.type)) {
            this.previewCache.getUrl(current.id).subscribe({
                next: (url: any) => {
                    if (url && this.selectedFile?.id === current.id) {
                        this.selectedFile.url = url;
                        this.persistUrlInTree(current.id, url);
                        const inFiltered = this.filteredFiles.find(f => f.id === current.id);
                        if (inFiltered) inFiltered.url = url;
                    }
                },
                error: () => { }
            });
        }

        this.endPointFilesService.checkFavorite(current.id).subscribe({
            next: (resp: any) => {
                const isFav = !!(resp?.is_favorite ?? resp?.favorite ?? resp?.data?.is_favorite ?? false);
                if (this.selectedFile?.id === current.id) {
                    this.selectedFile.favorite = isFav;
                }
            },
            error: () => { }
        });
    }

    openEditContent(file: FileItem): void {
        this.isEditingContent = true;
        this.editContentForm.patchValue({
            title: file.name || '',
            description: file.description || '',
            tags: file.tags || []  // si el API devuelve tags en el FileItem puedes mapearlos aquí
        });
    }

    cancelEditContent(): void {
        this.isEditingContent = false;
        this.editContentForm.reset();
    }

    saveEditContent(): void {
        if (!this.selectedFile || !this.editContentForm.valid) return;

        const payload = {
            content_id: this.selectedFile.id,
            title: this.editContentForm.value.title,
            description: this.editContentForm.value.description,
            tags: this.editContentForm.value.tags || []
        };

        this.endPointFilesService.editInfoContent(payload).subscribe({
            next: () => {
                // Actualizar el objeto local sin recargar todo el árbol
                this.selectedFile!.name = payload.title;
                this.selectedFile!.description = payload.description;
                this.selectedFile!.tags = payload.tags;

                // Sincronizar en filteredFiles y en el árbol
                const inFiltered = this.filteredFiles.find(f => f.id === this.selectedFile!.id);
                if (inFiltered) {
                    inFiltered.name = payload.title;
                    inFiltered.description = payload.description;
                    inFiltered.tags = payload.tags;
                }
                this.persistFileDataInTree(this.selectedFile!.id, payload.title, payload.description);

                this.message.success('Contenido actualizado correctamente.');
                this.isEditingContent = false;
            },
            error: () => {
                this.message.error('No se pudo actualizar el contenido.');
            }
        });
    }

    private persistFileDataInTree(fileId: number, name: string, description: string): void {
        if (!this.folderTreeRoot) return;
        const search = (node: FolderTreeNode): boolean => {
            const found = node.files.find(f => f.id === fileId);
            if (found) {
                found.name = name;
                found.description = description;
                return true;
            }
            return node.folders.some(child => search(child));
        };
        search(this.folderTreeRoot);
    }

    toggleFolderFav(folder: FolderItem): void {
        this.endPointFilesService.toggleFavorite(folder.id).subscribe({
            next: () => {
                folder.favorite = !folder.favorite;
                if (folder.favorite) {
                    if (!this.allFavFolders.find(f => f.id === folder.id)) {
                        this.allFavFolders = [...this.allFavFolders, { ...folder }];
                        this.applyFavoritesSearch();
                    }
                } else {
                    this.allFavFolders = this.allFavFolders.filter(f => f.id !== folder.id);
                    this.applyFavoritesSearch();
                }
                this.message.success(folder.favorite
                    ? `"${folder.name}" agregado a favoritos`
                    : `"${folder.name}" eliminado de favoritos`);
            },
            error: () => this.message.error('No se pudo actualizar favoritos.')
        });
    }

    toggleFileFav(file: FileItem): void {
        this.endPointFilesService.toggleFavorite(file.id).subscribe({
            next: () => {
                file.favorite = !file.favorite;
                if (this.selectedFile?.id === file.id) {
                    this.selectedFile = { ...file };
                }
                if (file.favorite) {
                    if (!this.allFavFiles.find(f => f.id === file.id)) {
                        this.allFavFiles = [...this.allFavFiles, { ...file }];
                        this.applyFavoritesSearch();
                    }
                } else {
                    this.allFavFiles = this.allFavFiles.filter(f => f.id !== file.id);
                    this.applyFavoritesSearch();
                }
                this.message.success(file.favorite
                    ? `"${file.name}" agregado a favoritos`
                    : `"${file.name}" eliminado de favoritos`);
            },
            error: () => this.message.error('No se pudo actualizar favoritos.')
        });
    }

    shareFile(file: FileItem): void {
        this.endPointUsersService.getContentPreviewUrl(file.id).subscribe({
            next: (resp: any) => {
                const previewUrl = (resp?.preview_url || resp?.url || '').toString().trim();
                if (previewUrl) {
                    file.url = previewUrl;
                    navigator.clipboard.writeText(previewUrl)
                        .then(() => this.message.success('URL copiada al portapapeles.'))
                        .catch(() => this.message.error('No se pudo copiar la URL al portapapeles.'));
                }
            },
            error: () => this.message.error('No se pudo obtener la previsualización.')
        });
    }

    openFilePreview(file: FileItem): void {
        if (!file?.id) return;

        const openWithUrl = (previewUrl: string) => {
            if (!previewUrl) {
                this.message.warning('No se encontró URL de preview.');
                return;
            }

            const isPdf = this.isPdfType(file.type);
            const isVideo = this.isVideoType(file.type);
            const isImage = this.isImageType(file.type);

            if (!isPdf && !isVideo && !isImage) {
                this.message.info('La previsualización no está disponible para este tipo de archivo.');
                return;
            }

            this.previewModalType = isPdf ? 'pdf' : isVideo ? 'video' : 'image';
            this.previewModalUrl = isPdf ? this.sanitizer.bypassSecurityTrustResourceUrl(previewUrl) : null;
            this.previewModalVideoUrl = isVideo ? this.sanitizer.bypassSecurityTrustUrl(previewUrl) : null;
            this.previewModalImageUrl = isImage ? this.sanitizer.bypassSecurityTrustUrl(previewUrl) : null;

            this.modal.create({
                nzTitle: file.name || 'Previsualización',
                nzContent: this.previewModalTpl,
                nzFooter: null,
                nzWidth: 980,
                nzMaskClosable: true
            });
        };

        if (file.url) {
            openWithUrl(file.url);
            return;
        }

        // Reutiliza el caché también para el modal de preview
        this.previewCache.getUrl(file.id).subscribe({
            next: (url: any) => {
                if (url) file.url = url;
                openWithUrl(url);
            },
            error: () => this.message.error('No se pudo obtener la previsualización.')
        });
    }

    contextMenu(event: MouseEvent, menu: NzDropdownMenuComponent, item: FileItem | FolderItem, type: 'file' | 'folder'): void {
        // Para no Admin una carpeta no tiene acciones disponibles: no se abre un menú vacío.
        if (!this.isAdmin && type === 'folder') return;
        event.preventDefault();
        event.stopPropagation();
        this.selectedContextItem = item;
        this.selectedContextType = type;
        this.nzContextMenuService.create(event, menu);
    }

    closeContextMenu(): void { this.nzContextMenuService.close(); }

    contextDownload(): void {
        if (this.selectedContextType !== 'file' || !this.selectedContextItem) {
            this.message.info('Solo se pueden descargar archivos.');
            this.closeContextMenu();
            return;
        }
        this.downloadFile(this.selectedContextItem as FileItem);
        this.closeContextMenu();
    }

    contextRename(): void {
        if (!this.selectedContextItem) { this.closeContextMenu(); return; }

        if (this.selectedContextType === 'folder') {
            const folder = this.selectedContextItem as FolderItem;
            this.renamingFolderId = folder.id;
            this.renamingFolderName = folder.name || '';
            this.closeContextMenu();
            return;
        }

        if (this.selectedContextType !== 'file') {
            this.message.info('Solo se pueden renombrar archivos o carpetas.');
            this.closeContextMenu();
            return;
        }
        const file = this.selectedContextItem as FileItem;
        this.renamingFileId = file.id;
        this.renamingFileName = file.name || '';
        this.closeContextMenu();
    }

    cancelRename(): void { this.renamingFileId = null; this.renamingFileName = ''; }

    cancelRenameFolder(): void { this.renamingFolderId = null; this.renamingFolderName = ''; }

    onRenameFolderKeydown(event: KeyboardEvent, folder: FolderItem): void {
        if (event.key === 'Enter') { event.preventDefault(); this.confirmRenameFolder(folder); return; }
        if (event.key === 'Escape') { event.preventDefault(); this.cancelRenameFolder(); }
    }

    confirmRenameFolder(folder: FolderItem): void {
        const newName = (this.renamingFolderName || '').trim();
        if (!newName) { this.cancelRenameFolder(); return; }
        if (!folder?.s3Key) { this.message.warning('No se pudo identificar la carpeta a renombrar.'); this.cancelRenameFolder(); return; }

        const fromPath = folder.s3Key;
        const segments = fromPath.split('/');
        segments[segments.length - 1] = newName;
        const toPath = segments.join('/');

        this.endPointFilesService.renameFolder({ from_path: fromPath, to_path: toPath, subcategory_id: this.activeSubcategoryId }).subscribe({
            next: () => {
                this.message.success('Carpeta renombrada correctamente.');
                this.cancelRenameFolder();
                const savedTreePath = [...this.currentTreePath];
                const savedFolderTrail = [...this.fileManagerFolderTrail];
                this.loadFilesBySubcategoryKeepingLevel(savedTreePath, savedFolderTrail);
            },
            error: () => { this.message.error('No se pudo renombrar la carpeta.'); this.cancelRenameFolder(); }
        });
    }

    onRenameKeydown(event: KeyboardEvent, file: FileItem): void {
        if (event.key === 'Enter') { event.preventDefault(); this.confirmRename(file); return; }
        if (event.key === 'Escape') { event.preventDefault(); this.cancelRename(); }
    }

    confirmRename(file: FileItem): void {
        const newTitle = (this.renamingFileName || '').trim();
        if (!newTitle) { this.cancelRename(); return; }
        if (!file?.id) { this.message.warning('No se pudo identificar el archivo a renombrar.'); this.cancelRename(); return; }

        this.service.renameContent(file.id, newTitle).subscribe({
            next: () => {
                file.name = newTitle;
                if (this.selectedFile?.id === file.id) this.selectedFile = { ...this.selectedFile, name: newTitle };
                this.message.success('Archivo renombrado correctamente.');
                this.cancelRename();
            },
            error: () => { this.message.error('No se pudo renombrar el archivo.'); this.cancelRename(); }
        });
    }

    contextMove(): void {
        if (!this.selectedContextItem) { this.closeContextMenu(); return; }

        if (!this.activeBrandId || !this.currentDepartmentSubcategories.length) {
            this.message.warning('La funcionalidad de mover solo está disponible dentro de una brand con subcategorías.');
            this.closeContextMenu();
            return;
        }

        this.moveContextItem = this.selectedContextItem;
        this.moveItemIsFolder = this.selectedContextType === 'folder';
        this.closeContextMenu();

        // Arrancar en el nivel de subcategorías (primer nivel navegable)
        this.moveBreadcrumbs = [];
        this.moveCurrentNode = null;
        this.moveCurrentSubcategoryId = null;
        this.moveSelectedFolderId = null;
        this.moveSelectedFolderNode = null;
        this.moveSelectedSubcategoryId = null;
        this.moveAvailableFolders = [];
        this.moveAvailableSubcategories = this.currentDepartmentSubcategories.filter(
            s => !!s.id && !!s.name
        );

        this.moveModalRef = this.modal.create({
            nzTitle: `Mover "${this.moveContextItem.name}"`,
            nzContent: this.moveTpl,
            nzFooter: this.moveFooterTpl,
            nzViewContainerRef: this.viewContainerRef,
            nzWidth: 500,
            nzMaskClosable: false,
        });
    }

    /** Entra a una subcategoría: carga sus carpetas via API */
    moveNavIntoSubcategory(sub: SubcategoryItem): void {
        if (!sub.id || !this.activeBrandId) return;

        this.moveLoadingFolders = true;
        this.moveCurrentSubcategoryId = sub.id;
        this.moveSelectedFolderId = null;
        this.moveSelectedFolderNode = null;
        this.moveSelectedSubcategoryId = sub.id; // seleccionar la raíz de esta subcategoría por defecto
        this.moveBreadcrumbs = [{ name: sub.name!, node: null, subcategoryId: sub.id }];

        this.endPointFilesService.getContentBySubcategory(this.activeBrandId, sub.id, undefined).subscribe({
            next: (resp: any) => {
                const items = this.extractFilesFromContentResponse(resp);
                const tree = this.buildTreeFromPathItems(items);
                this.moveCurrentNode = tree;
                this.refreshMoveAvailableFolders();
                this.moveLoadingFolders = false;
            },
            error: () => {
                this.moveCurrentNode = null;
                this.moveAvailableFolders = [];
                this.moveLoadingFolders = false;
                this.message.warning('No se pudieron cargar las carpetas de esta subcategoría.');
            }
        });
    }

    /** Entra a una carpeta dentro de la subcategoría activa */
    moveNavIntoFolder(folder: FolderItem): void {
        const treeNode = this.moveCurrentNode?.folders.find(fn => fn.id === folder.id);
        if (!treeNode) return;

        this.moveBreadcrumbs = [...this.moveBreadcrumbs, { name: folder.name, node: treeNode, subcategoryId: this.moveCurrentSubcategoryId }];
        this.moveCurrentNode = treeNode;
        this.moveSelectedFolderId = null;
        this.moveSelectedFolderNode = null;
        this.refreshMoveAvailableFolders();
    }

    /** Refresca la lista de carpetas del nodo actual */
    private refreshMoveAvailableFolders(): void {
        if (!this.moveCurrentNode) { this.moveAvailableFolders = []; return; }

        const itemId = (this.moveContextItem as any)?.id;
        const itemName = (this.moveContextItem as any)?.name;

        this.moveAvailableFolders = this.moveCurrentNode.folders
            .filter(fn => {
                if (this.moveItemIsFolder && (fn.id === itemId || fn.name === itemName)) return false;
                return true;
            })
            .map(fn => ({
                id: fn.id,
                name: fn.name,
                count: fn.files.length + fn.folders.length,
                favorite: false,
                parentId: null,
                s3Key: fn.s3Key || fn.fullPath
            } as FolderItem));
    }

    /** Click simple → selecciona como destino */
    selectMoveTarget(folder: FolderItem): void {
        this.moveSelectedFolderId = folder.id;
        this.moveSelectedFolderNode =
            this.moveCurrentNode?.folders.find(fn => fn.id === folder.id) ||
            this.moveCurrentNode?.folders.find(fn => fn.name === folder.name) ||
            null;
        this.moveSelectedSubcategoryId = this.moveCurrentSubcategoryId;
    }
    /** Navega a la raíz (lista de subcategorías) */
    moveNavToRoot(): void {
        this.moveBreadcrumbs = [];
        this.moveCurrentNode = null;
        this.moveCurrentSubcategoryId = null;
        this.moveSelectedFolderId = null;
        this.moveSelectedFolderNode = null;
        this.moveSelectedSubcategoryId = null;
        this.moveAvailableFolders = [];
    }

    /** Navega a un crumb anterior */
    moveNavToCrumb(index: number): void {
        const crumb = this.moveBreadcrumbs[index];
        this.moveBreadcrumbs = this.moveBreadcrumbs.slice(0, index + 1);
        this.moveCurrentNode = crumb.node;
        this.moveCurrentSubcategoryId = crumb.subcategoryId;
        this.moveSelectedFolderId = null;
        this.moveSelectedFolderNode = null;
        // Al navegar a un crumb, la raíz de esa subcategoría queda seleccionada por defecto
        this.moveSelectedSubcategoryId = crumb.subcategoryId;
        if (crumb.node) {
            this.refreshMoveAvailableFolders();
        } else {
            // Volvimos a la raíz de la subcategoría, recargar árbol
            const sub = this.currentDepartmentSubcategories.find(s => s.id === crumb.subcategoryId);
            if (sub) this.moveNavIntoSubcategory(sub);
        }
    }

    isMoveTargetDisabled(folder: FolderItem): boolean {
        if (!this.moveItemIsFolder) return false;
        return folder.id === (this.moveContextItem as FolderItem)?.id;
    }

    getMoveDestinationLabel(): string {
        if (this.moveSelectedFolderNode) {
            return this.moveSelectedFolderNode.name;
        }
        if (this.moveSelectedSubcategoryId) {
            const sub = this.currentDepartmentSubcategories.find(s => s.id === this.moveSelectedSubcategoryId);
            const subName = sub?.name || 'subcategoría';
            if (this.moveBreadcrumbs.length > 0) {
                const lastCrumb = this.moveBreadcrumbs[this.moveBreadcrumbs.length - 1];
                return lastCrumb.node ? lastCrumb.name : `Raíz de ${subName}`;
            }
            return `Raíz de ${subName}`;
        }
        return 'Selecciona un destino';
    }

    canConfirmMove(): boolean {
        if (!this.moveContextItem || this.moveLoadingFolders) return false;
        // Debe haber al menos una subcategoría seleccionada
        if (!this.moveSelectedSubcategoryId) return false;
        // Si es la misma subcategoría, verificar que el destino sea diferente al origen
        if (this.moveSelectedSubcategoryId === this.activeSubcategoryId) {
            const targetPath = this.getMoveTargetPath();
            const currentPath = this.currentTreePath.join('/');
            return targetPath !== currentPath;
        }
        return true;
    }

    private getMoveTargetPath(): string {
        if (this.moveSelectedFolderNode) return this.moveSelectedFolderNode.fullPath;
        if (this.moveCurrentNode && this.moveCurrentNode.name !== '__root__') return this.moveCurrentNode.fullPath;
        return '';
    }

    cancelMove(): void {
        this.moveModalRef?.close();
        this.moveContextItem = null;
        this.isMoving = false;
    }

    confirmMove(): void {
        if (!this.moveContextItem || this.isMoving || !this.moveSelectedSubcategoryId) return;

        const item = this.moveContextItem;
        const brandId = this.activeBrandId;
        const targetSubcategoryId = this.moveSelectedSubcategoryId;

        if (!brandId) {
            this.message.warning('No se pudo determinar el contexto de la operación.');
            return;
        }

        // Calcular la ruta base de la subcategoría destino
        const targetSub = this.currentDepartmentSubcategories.find(s => s.id === targetSubcategoryId);
        const targetSubSlug = this.slugifyPathPart(targetSub?.name || '');
        const entitySlug = this.activeEntityTrail.map(e => this.slugifyPathPart(e)).join('/');
        const subcategoryBasePath = `${entitySlug}/${targetSubSlug}`;

        // Calcular ruta relativa del destino (sin prefijo entity/subcategory)
        const folderRelativePath = this.moveSelectedFolderNode?.fullPath ||
            (this.moveCurrentNode && this.moveCurrentNode.name !== '__root__'
                ? this.moveCurrentNode.fullPath
                : '');

        const targetBasePath = folderRelativePath
            ? `${subcategoryBasePath}/${folderRelativePath}`
            : subcategoryBasePath;

        console.log('subcategoryBasePath:', subcategoryBasePath);
        console.log('folderRelativePath:', folderRelativePath);
        console.log('targetBasePath:', targetBasePath);

        if (this.moveItemIsFolder) {
            const folder = item as FolderItem;
            const s3Key = folder.s3Key;
            if (!s3Key) {
                this.message.warning('No se pudo identificar la ruta de la carpeta.');
                return;
            }
            const folderName = s3Key.split('/').filter(Boolean).pop() || folder.name;
            const toPath = `${targetBasePath}/${folderName}`;

            console.log('Moviendo carpeta — from:', s3Key, '| to:', toPath);

            this.isMoving = true;
            this.endPointFilesService.moveFolder({
                from_path: s3Key,
                to_path: toPath,
                subcategory_id: targetSubcategoryId
            }).subscribe({
                next: () => { this.onMoveSuccess(folder.name); },
                error: () => { this.message.error('No se pudo mover la carpeta.'); this.isMoving = false; }
            });

        } else {
            const file = item as FileItem;
            const fileNameFromS3 = file.s3Key?.split('/').filter(Boolean).pop() || file.name;
            const payload = {
                content_id: file.id,
                path_destination: `${targetBasePath}/${fileNameFromS3}`,
                entity_id: brandId,
                subcategory_id: targetSubcategoryId
            };

            console.log('Payload para mover contenido:', payload);

            this.isMoving = true;
            this.endPointFilesService.moveContent(payload).subscribe({
                next: () => { this.onMoveSuccess(file.name); },
                error: () => { this.message.error('No se pudo mover el archivo.'); this.isMoving = false; }
            });
        }
    }

    private onMoveSuccess(name: string): void {
        this.isMoving = false;
        this.message.success(`"${name}" movido correctamente.`);
        this.moveModalRef?.close();
        this.moveContextItem = null;

        const savedTreePath = [...this.currentTreePath];
        const savedFolderTrail = [...this.fileManagerFolderTrail];
        this.loadFilesBySubcategoryKeepingLevel(savedTreePath, savedFolderTrail);
    }

    contextDelete(): void {
        if (!this.selectedContextItem) { this.closeContextMenu(); return; }

        if (this.selectedContextType === 'folder') {
            this.deleteFolderWithConfirm(this.selectedContextItem as FolderItem);
        } else {
            this.deleteFileItem(this.selectedContextItem as FileItem);
        }
    }

    private deleteFileItem(file: FileItem): void {
        const id = Number(file?.id);
        const name = file?.name || 'item';

        if (!id) { this.message.warning('No se pudo identificar el archivo a eliminar.'); this.closeContextMenu(); return; }

        this.service.deleteContent(id).subscribe({
            next: () => {
                this.previewCache.invalidate(id);
                this.message.success(`"${name}" eliminado correctamente.`);
                this.closeContextMenu();
                this.selectedFile = null;
                this.loadFilesBySubcategory();
            },
            error: () => { this.message.error(`No se pudo eliminar "${name}".`); this.closeContextMenu(); }
        });
    }

    private deleteFolderWithConfirm(folder: FolderItem): void {
        const name = folder?.name || 'carpeta';
        const s3Key = folder?.s3Key;

        console.log('Intentando eliminar carpeta:', { name, s3Key, folder });

        this.closeContextMenu();

        if (!s3Key) {
            this.message.warning('No se pudo determinar la ruta de la carpeta para eliminarla.');
            return;
        }

        this.modal.confirm({
            nzTitle: `Eliminar la carpeta "${name}"`,
            nzContent: `<b>Atención:</b> Se eliminarán permanentemente todos los archivos y subcarpetas que contiene. Esta acción no se puede deshacer.`,
            nzOkText: 'Sí, eliminar todo',
            nzOkDanger: true,
            nzCancelText: 'Cancelar',
            nzOnOk: () => new Promise((resolve, reject) => {
                this.service.deleteFolder({ path: s3Key }).subscribe({
                    next: () => {
                        this.message.success(`La carpeta "${name}" y su contenido fueron eliminados correctamente.`);
                        this.selectedFile = null;

                        // Si estamos dentro de la carpeta eliminada, retroceder un nivel
                        if (this.currentTreePath[this.currentTreePath.length - 1] === name) {
                            this.currentTreePath = this.currentTreePath.slice(0, -1);
                            this.fileManagerFolderTrail = this.fileManagerFolderTrail.slice(0, -1);
                        }

                        const savedTreePath = [...this.currentTreePath];
                        const savedFolderTrail = [...this.fileManagerFolderTrail];
                        this.loadFilesBySubcategoryKeepingLevel(savedTreePath, savedFolderTrail);
                        resolve(true);
                    },
                    error: () => {
                        this.message.error(`No se pudo eliminar la carpeta "${name}".`);
                        reject();
                    }
                });
            })
        });
    }

    // ----------------------------------------------------------------
    // UI helpers
    // ----------------------------------------------------------------
    private getPaletteStyle(index: number): { color: string; bgColor: string; icon: string } {
        const palette = [
            { color: '#1E4FC2', bgColor: '#EFF6FF', icon: '📁' },
            { color: '#0891B2', bgColor: '#ECFEFF', icon: '💻' },
            { color: '#059669', bgColor: '#F0FDF4', icon: '📋' },
            { color: '#D97706', bgColor: '#FFFBEB', icon: '🎪' },
            { color: '#7C3AED', bgColor: '#F5F3FF', icon: '📢' },
        ];
        return palette[index % palette.length];
    }

    private findEntityByName(entities: DepartmentEntityItem[], name: string): DepartmentEntityItem | null {
        const normalized = this.normalizeText(name);
        return entities.find(e => this.normalizeText(e.name) === normalized) || null;
    }

    private normalizeText(value: string): string {
        return (value || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    }

    private parseNumberParam(value: string | null): number | null {
        if (!value) return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    private loadBrandInfo(brandId: number, done: () => void): void {
        this.endPointFilesService.getBrandById(brandId).subscribe({
            next: (resp: any) => {
                const data = this.extractBrandData(resp);
                this.brandInfo = data;
                const resolvedName = this.resolveBrandName(data);
                if (resolvedName) this.activeBrand = resolvedName;
                done();
            },
            error: () => { this.brandInfo = null; done(); }
        });
    }

    private extractBrandData(resp: any): BrandInfoItem | null {
        if (!resp) return null;
        if (resp.data && typeof resp.data === 'object') {
            if (Array.isArray(resp.data)) return resp.data[0] || null;
            return resp.data;
        }
        if (Array.isArray(resp)) return resp[0] || null;
        if (typeof resp === 'object') return resp;
        return null;
    }

    private resolveBrandName(brand: BrandInfoItem | null): string {
        if (!brand) return '';
        return (brand.name || brand.brand_name || brand.title || '').toString().trim();
    }

    getSubcategoryDisplayName(name: string): string {
        const section = this.translationService.translations['SUBCATEGORIES'] as Record<string, string> | undefined;
        return section?.[name?.trim().toUpperCase()] || name;
    }

    getCardDescription(card: CategoryCard): string {
        const isEn = this.translationService.currentLang === 'en';
        const fromDb = isEn ? (card.descriptionEn || card.description) : card.description;
        if (fromDb) return fromDb;
        if (!card.descriptionKey) return '';
        const template = this.getTranslationValue(card.descriptionKey);
        return template ? template.replace('{{name}}', this.getSubcategoryDisplayName(card.title)) : '';
    }

    private getTranslationValue(key: string): string {
        const value = key.split('.').reduce<any>(
            (acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined),
            this.translationService.translations
        );
        return typeof value === 'string' ? value : '';
    }

    getBrandDisplayName(): string { return this.resolveBrandName(this.brandInfo) || this.activeBrand; }
    getBrandDisplayDescription(): string { return (this.brandInfo?.description || '').toString().trim(); }
    getBrandDisplayLogo(): string {
        return (this.brandInfo?.logo || this.brandInfo?.logo_url || '').toString().trim();
    }

    isImageType(type: string): boolean {
        return ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes((type || '').toLowerCase());
    }
    isVideoType(type: string): boolean {
        return ['mp4', 'mov', 'avi', 'webm', 'mkv'].includes((type || '').toLowerCase());
    }
    isPdfType(type: string): boolean { return (type || '').toLowerCase() === 'pdf'; }

    getFileIcon(type: string): string {
        const map: Record<string, string> = {
            png: '🖼️', jpg: '🖼️', jpeg: '🖼️', svg: '🖼️', gif: '🖼️', webp: '🖼️',
            mp4: '🎬', mov: '🎬', avi: '🎬', pdf: '📄',
            ai: '🎨', psd: '🎨', eps: '🎨',
            zip: '🗜️', rar: '🗜️',
            xlsx: '📊', xls: '📊', docx: '📝', doc: '📝', pptx: '📽️',
        };
        return map[type?.toLowerCase()] || '📎';
    }

    private loadFilesBySubcategory(folderId?: number | null): void {
        const brandId = this.activeBrandId || this.getDepartmentIdByBrand(this.activeBrand);
        const subcategoryId = this.activeSubcategoryId;

        if (!brandId || !subcategoryId) {
            this.filteredFolders = [];
            this.filteredFiles = [];
            this.allFolders = [];
            this.allFiles = [];
            this.folderTreeRoot = null;
            return;
        }

        const apiFolderId = this.activeSubcategoryId ? undefined : (folderId ?? this.currentFolderId);

        this.endPointFilesService.getContentBySubcategory(brandId, subcategoryId, apiFolderId).subscribe({
            next: (resp: any) => {
                const items = this.extractFilesFromContentResponse(resp);

                if (this.activeSubcategoryId) {
                    this.folderTreeRoot = this.buildTreeFromPathItems(items);
                    if (folderId === null || folderId === undefined) {
                        this.currentTreePath = [];
                        this.fileManagerFolderTrail = [];
                    }
                    this.renderCurrentTreeLevel();
                    return;
                }

                const folders = items.filter((item: any) => this.isFolderItem(item)).map((item: any) => this.toFolderItem(item));
                const files = items.filter((item: any) => !this.isFolderItem(item)).map((item: any) => this.toFileItem(item));

                this.currentFolderId = folderId ?? this.currentFolderId ?? null;
                this.allFolders = folders;
                this.filteredFolders = folders;
                this.allFiles = files;
                this.filteredFiles = files;
                this.selectedFile = null;
                this.refreshBreadcrumbs();

                if (this.pendingSelectContentId) {
                    const target = this.filteredFiles.find(f => f.id === this.pendingSelectContentId);
                    if (target) { this.selectFile(target); this.pendingSelectContentId = null; }
                }
            },
            error: () => {
                this.allFolders = []; this.filteredFolders = [];
                this.allFiles = []; this.filteredFiles = [];
                this.selectedFile = null; this.folderTreeRoot = null;
                this.message.warning('No se pudo cargar el contenido de la subcategoría.');
            }
        });
    }

    private extractFilesFromContentResponse(resp: any): any[] {
        if (!resp) return [];
        if (Array.isArray(resp?.data)) return resp.data;
        if (Array.isArray(resp)) return resp;
        if (Array.isArray(resp?.items)) return resp.items;
        if (Array.isArray(resp?.files)) return resp.files;
        return [];
    }

    private isFolderItem(item: any): boolean {
        const candidates = [
            item?.type, item?.item_type, item?.content_type, item?.kind,
            item?.resource_type, item?.mime_type, item?.mimetype, item?.file_type, item?.extension
        ].map((v: any) => (v || '').toString().toLowerCase().trim());

        if (item?.is_folder === true || item?.folder === true) return true;
        if (item?.is_file === false) return true;
        if (item?.folder_id === null && Number(item?.id) > 0 && String(item?.name || item?.hidden_file || '').trim().length > 0) {
            if (candidates.some(v => v.includes('folder') || v.includes('directory') || v.includes('carpeta'))) return true;
        }
        if (candidates.some(v => v === 'folder' || v === 'directory' || v === 'carpeta')) return true;
        if (candidates.some(v => v === 'application/folder' || v === 'inode/directory')) return true;
        if (item?.children_count !== undefined || item?.items_count !== undefined) return true;
        if ((item?.hidden_file || '').toString().trim().length > 0 && candidates.some(v => v.includes('folder') || v === '')) return true;
        if ((item?.hidden_file || '').toString().trim().length > 0 && (item?.file_url || item?.download_url || item?.url)) return false;
        if ((item?.name || '').toString().trim().length > 0 && !item?.file_url && !item?.download_url && !item?.url && candidates.includes('folder')) return true;
        return false;
    }

    private toFolderItem(item: any): FolderItem {
        console.log(item)
        const childrenCount = Number(item?.children_count ?? item?.items_count ?? item?.count ?? 0);
        return {
            id: Number(item?.id) || Math.floor(Math.random() * 1000000000),
            name: (item?.title || item?.name || item?.folder_name || item?.hidden_file || 'Carpeta').toString(),
            count: Number.isFinite(childrenCount) ? childrenCount : 0,
            favorite: !!item?.favorite,
            parentId: item?.parent_id ?? this.currentFolderId ?? null,
            brand: (this.activeBrand || this.getBrandDisplayName() || '').toString() || undefined
        };
    }

    private toFileItem(item: any): FileItem {
        const rawType = (item?.file_type || item?.extension || item?.mime_type || '').toString().trim();
        const normalizedRawType = rawType.replace('.', '').toLowerCase();
        const type = normalizedRawType.includes('/') ? normalizedRawType.split('/').pop() || 'file' : (normalizedRawType || 'file');
        const size_to_mb = item?.file_size_bytes
            ? (item.file_size_bytes / (1024 * 1024)).toFixed(2) + ' MB'
            : (item?.file_size || '—').toString();

        const nameFromKey = (() => {
            const key = (item?.s3_key || item?.key || '').toString().trim();
            if (!key) return '';
            const segments = key.split('/').filter(Boolean);
            return segments.length ? segments[segments.length - 1] : '';
        })();

        return {
            id: Number(item?.id) || Math.floor(Math.random() * 1000000000),
            name: (item?.title || item?.name || item?.file_name || nameFromKey || item?.hidden_file || 'Archivo').toString(),
            description: (item?.description || '').toString(),
            type,
            size: size_to_mb,
            uploaded_at: (item?.uploaded_at || item?.created_at || new Date().toISOString()).toString(),
            uploaded_by: (item?.uploaded_by || item?.user_name || item?.owner || 'N/A').toString(),
            brand: (this.activeBrand || this.getBrandDisplayName() || this.activeBrand || 'N/A').toString(),
            category: (item?.category || this.activeSubcategory || `Subcategoría ${this.activeSubcategoryId || ''}`).toString(),
            downloads: Number(item?.downloads || item?.download_count || 0),
            favorite: !!item?.favorite,
            folderId: item?.folder_id ?? null,
            url: (item?.url || item?.file_url || item?.download_url || '').toString() || undefined,
            s3Key: (item?.s3_key || item?.key || '').toString() || undefined,
            tags: Array.isArray(item?.tags)
                ? item.tags
                : typeof item?.tags === 'string'
                    ? item.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
                    : [],
        };
    }

    getBrandStyle(brand: string): string {
        const styles: Record<string, string> = {
            NUPEC: 'background:#EFF6FF;color:#1E4FC2',
            NUCAN: 'background:#F0FDF4;color:#15803D',
            GALOPE: 'background:#FFF7ED;color:#C2410C',
            'ÓPTIMO': 'background:#FAF5FF;color:#7E22CE',
            OPTIMO: 'background:#FAF5FF;color:#7E22CE',
        };
        return styles[brand?.toUpperCase()] || 'background:#F1F5F9;color:#475569';
    }

    addNewMaterial(): void {
        this.resetUploadMaterialForm();
        this.modalRef = this.modal.create({
            nzTitle: 'Agregar nuevo material',
            nzContent: this.tplContent,
            nzFooter: this.tplFooter,
            nzViewContainerRef: this.viewContainerRef,
            nzData: {},
            nzMaskClosable: false,
            nzClosable: true,
            nzWidth: 560,
        });
    }

    triggerFileInput(): void { this.fileInputRef?.nativeElement.click(); }

    onMaterialFileSelected(event: Event): void {
        const input = event.target as HTMLInputElement;
        this.uploadMaterialFile = input?.files?.[0] || null;
    }

    onTagInputKeydown(event: KeyboardEvent): void {
        if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); this.addTagFromInput(); }
    }

    addTagFromInput(): void {
        const normalized = (this.uploadMaterialTagInput || '').trim();
        if (!normalized) return;
        if (this.uploadMaterialTags.includes(normalized)) { this.uploadMaterialTagInput = ''; return; }
        if (this.uploadMaterialTags.length >= this.MAX_TAGS) { this.message.warning(`Máximo ${this.MAX_TAGS} tags`); return; }
        this.uploadMaterialTags = [...this.uploadMaterialTags, normalized];
        this.uploadMaterialTagInput = '';
    }

    removeTag(tag: string): void { this.uploadMaterialTags = this.uploadMaterialTags.filter(t => t !== tag); }

    removeSelectedFile(): void {
        this.uploadMaterialFile = null;
        if (this.fileInputRef?.nativeElement) this.fileInputRef.nativeElement.value = '';
    }

    saveNewMaterial(): void {
        if (!this.uploadMaterialTitle.trim()) { this.message.warning('El título es obligatorio.'); return; }
        if (!this.uploadMaterialFile) { this.message.warning('Debes seleccionar un archivo.'); return; }
        this.message.success('Material agregado correctamente (pendiente integración API).');
        this.modalRef?.close();
        this.resetUploadMaterialForm();
    }

    cancelNewMaterial(): void { this.modalRef?.close(); this.resetUploadMaterialForm(); }

    preventOpen(open: boolean): void { /* noop */ }

    private resetUploadMaterialForm(): void {
        this.uploadMaterialFile = null;
        this.uploadMaterialTitle = '';
        this.uploadMaterialDescription = '';
        this.uploadMaterialTags = [];
        this.uploadMaterialTagInput = '';
        if (this.fileInputRef?.nativeElement) this.fileInputRef.nativeElement.value = '';
    }

    private resolveSubcategoryDisplayName(): string {
        if (this.activeSubcategory?.trim()) return this.activeSubcategory.trim();
        if (!this.activeSubcategoryId) return '';
        const found = this.currentDepartmentSubcategories.find(s => Number(s.id) === Number(this.activeSubcategoryId));
        return (found?.name || '').toString().trim();
    }

    private getBaseBreadcrumbCount(): number {
        const departmentLabel = this.getCurrentDepartmentName();
        const subcategoryLabel = this.resolveSubcategoryDisplayName();
        const entityCrumbs = this.activeEntityTrail.length > 0
            ? this.activeEntityTrail
            : (this.getBrandDisplayName() || this.activeBrand ? [this.getBrandDisplayName() || this.activeBrand] : []);

        return [
            ...(departmentLabel ? [departmentLabel] : []),
            ...entityCrumbs,
            ...(subcategoryLabel ? [subcategoryLabel] : [])
        ].filter(v => (v || '').trim().length > 0).length;
    }

    private refreshBreadcrumbs(): void { this.rebuildFileManagerBreadcrumb(); }

    private enterDepartmentMode(): void {
        const dept = this.menuDepartments.find(d => d.department_id === this.departmentId);
        if (!dept || !dept.entities.length) {
            this.message.warning('No se encontraron entidades para este departamento.');
            return;
        }
        const rootEntities = dept.entities.filter(e => e.parent_entity_id === null);
        this.departmentEntities = dept.entities.map(e => ({
            id: e.id, name: e.name, logo: e.logo, parent_entity_id: e.parent_entity_id
        }));
        this.categoryCards = this.filterCardsByAccess(rootEntities.map((entity, index) => this.toEntityCard(entity, index)));
        this.currentEntityId = null;
        this.activeEntityTrail = [];
        this.viewMode = 'categories';
        this.breadcrumbs = [{ label: dept.department_name, folderId: null, crumbType: 'department', departmentId: dept.department_id }];
        this.brandInfo = null;

        this.endPointFilesService.getSubcategoriesByDepartment(dept.department_id).subscribe({
            next: (resp: SubcategoriesApiResponse) => {
                this.currentDepartmentSubcategories = Array.isArray(resp?.data) ? resp.data : [];
            },
            error: () => { this.currentDepartmentSubcategories = []; }
        });
    }

    private rebuildFileManagerBreadcrumb(): void {
        const departmentLabel = this.getCurrentDepartmentName();
        const departmentId = this.getCurrentDepartmentId();
        const subcategoryLabel = this.resolveSubcategoryDisplayName();

        const entityCrumbs = this.activeEntityTrail.length > 0
            ? this.activeEntityTrail
            : (this.getBrandDisplayName() || this.activeBrand ? [this.getBrandDisplayName() || this.activeBrand] : []);

        const entityCrumbItems = this.buildEntityCrumbItemsFromTrail(entityCrumbs);

        this.breadcrumbs = [
            ...(departmentLabel ? [{ label: departmentLabel, folderId: null, crumbType: 'department' as const, departmentId }] : []),
            ...entityCrumbItems,
            ...(subcategoryLabel ? [{ label: subcategoryLabel, folderId: null, crumbType: 'subcategory' as const, subcategoryId: this.activeSubcategoryId }] : []),
            ...this.fileManagerFolderTrail.map(f => ({ ...f, crumbType: 'folder' as const }))
        ];

        const uploadEntityParts = entityCrumbs;
        this.currentBreadcrumbPath = this.buildBreadcrumbPathForUpload(
            uploadEntityParts, subcategoryLabel, this.currentTreePath
        );
    }

    private ensureSubcategoryContextForBreadcrumb(): void {
        if (!this.activeSubcategoryId) return;
        if (!this.getCurrentDepartmentId()) return;

        if (this.resolveSubcategoryDisplayName()) { this.rebuildFileManagerBreadcrumb(); return; }

        const departmentId = this.getCurrentDepartmentId();
        if (!departmentId) return;

        this.endPointFilesService.getSubcategoriesByDepartment(departmentId).subscribe({
            next: (resp: SubcategoriesApiResponse) => {
                const subcategories: SubcategoryItem[] = Array.isArray(resp?.data) ? resp.data : [];
                this.currentDepartmentSubcategories = subcategories;
                const resolved = this.resolveSubcategoryDisplayName();
                if (resolved) { this.activeSubcategory = resolved; this.rebuildFileManagerBreadcrumb(); }
            },
            error: () => { }
        });
    }

    private getCurrentDepartmentName(): string {
        const departmentId = this.getCurrentDepartmentId();
        if (!departmentId) return '';
        const found = this.menuDepartments.find(d => d.department_id === departmentId);
        return (found?.department_name || '').toString().trim();
    }

    private buildEntityCrumbItems(entityId: number | null): BreadcrumbItem[] {
        if (!entityId || !this.departmentEntities.length) {
            const name = this.getBrandDisplayName() || this.activeBrand;
            return name ? [{ label: name, folderId: null, crumbType: 'entity', entityId }] : [];
        }

        const items: BreadcrumbItem[] = [];
        let current: DepartmentEntityItem | undefined = this.departmentEntities.find(e => e.id === entityId);

        while (current) {
            items.unshift({ label: current.name, folderId: null, crumbType: 'entity', entityId: current.id });
            const parentId = current.parent_entity_id;
            current = parentId != null ? this.departmentEntities.find(e => e.id === parentId) : undefined;
        }

        return items;
    }

    private buildEntityCrumbItemsFromTrail(trail: string[]): BreadcrumbItem[] {
        return trail.map(name => {
            const entity = this.departmentEntities.find(e => this.normalizeText(e.name) === this.normalizeText(name));
            return { label: name, folderId: null, crumbType: 'entity' as const, entityId: entity?.id ?? null };
        });
    }

    private buildEntityTrail(entityId: number | null): string[] {
        if (!entityId || !this.departmentEntities.length) {
            const name = this.getBrandDisplayName() || this.activeBrand;
            return name ? [name] : [];
        }

        const trail: string[] = [];
        let current: DepartmentEntityItem | undefined = this.departmentEntities.find(e => e.id === entityId);

        while (current) {
            trail.unshift(current.name);
            const parentId = current.parent_entity_id;
            current = parentId != null ? this.departmentEntities.find(e => e.id === parentId) : undefined;
        }

        return trail;
    }

    private slugifyPathPart(value: string): string {
        return (value || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    private getSubcategorySlug(): string {
        return this.slugifyPathPart(this.resolveSubcategoryDisplayName() || this.activeSubcategory || '');
    }

    private extractPathParts(pathValue: string): string[] {
        return (pathValue || '').split('/').map(p => (p || '').trim()).filter(Boolean);
    }

    private buildTreeFromPathItems(items: any[]): FolderTreeNode {
        const root: FolderTreeNode = { id: 0, name: '__root__', fullPath: '', folders: [], files: [] };
        const subcategorySlug = this.getSubcategorySlug();

        for (const rawItem of items) {
            const itemPath = (rawItem?.path || rawItem?.folder_path || rawItem?.s3_key || rawItem?.key || '').toString().trim();
            const parts = this.extractPathParts(itemPath);
            const fileLikeName = (rawItem?.name || rawItem?.file_name || rawItem?.title || rawItem?.hidden_file || '').toString().trim();
            const isFolder = this.isFolderItem(rawItem);

            if (!parts.length) {
                if (isFolder) { this.ensureFolderNode(root, fileLikeName || 'Carpeta', Number(rawItem?.id) || undefined); }
                else { root.files.push(this.toFileItem(rawItem)); }
                continue;
            }

            const subIndex = subcategorySlug ? parts.findIndex(p => this.slugifyPathPart(p) === subcategorySlug) : -1;
            const relativeParts = subIndex >= 0 ? parts.slice(subIndex + 1) : [];

            if (relativeParts.length === 0) {
                if (isFolder) { this.ensureFolderNode(root, fileLikeName || parts[parts.length - 1] || 'Carpeta', Number(rawItem?.id) || undefined); }
                else { root.files.push(this.toFileItem(rawItem)); }
                continue;
            }

            let currentNode = root;

            if (isFolder) {
                const folderId = Number(rawItem?.id) || undefined;
                relativeParts.forEach((segment, idx) => {
                    const id = idx === relativeParts.length - 1 ? folderId : undefined;
                    currentNode = this.ensureFolderNode(currentNode, segment, id);
                });
                if (itemPath) { currentNode.s3Key = itemPath; }
            } else {
                const mappedFile = this.toFileItem(rawItem);
                const effectiveFileName = (mappedFile.name || fileLikeName || '').toString().trim();
                const parents = relativeParts.slice(0, -1);
                for (const segment of parents) { currentNode = this.ensureFolderNode(currentNode, segment); }
                if (!mappedFile.name || mappedFile.name === 'Archivo') {
                    mappedFile.name = effectiveFileName || relativeParts[relativeParts.length - 1] || 'Archivo';
                }
                currentNode.files.push(mappedFile);
            }
        }

        return root;
    }

    private ensureFolderNode(parent: FolderTreeNode, folderName: string, realId?: number): FolderTreeNode {
        const normalized = this.slugifyPathPart(folderName || '');
        let found = parent.folders.find(f => this.slugifyPathPart(f.name) === normalized);

        if (!found) {
            found = {
                id: realId ?? Math.floor(Math.random() * 1000000000),
                name: folderName || 'Carpeta',
                fullPath: parent.fullPath ? `${parent.fullPath}/${folderName}` : folderName,
                folders: [],
                files: []
            };
            parent.folders.push(found);
        } else if (realId && found.id !== realId) {
            found.id = realId;
        }

        return found;
    }

    private buildBreadcrumbPathForUpload(entityParts: string[], subcategory: string, folderTrail: string[] = []): string {
        const parts = [...entityParts, subcategory]
            .map(v => (v || '').trim()).filter(Boolean)
            .map(v => this.slugifyPathPart(v)).filter(Boolean);

        const folderParts = (folderTrail || [])
            .map(v => (v || '').trim()).filter(Boolean)
            .map(v => this.slugifyPathPart(v)).filter(Boolean);

        return [...parts, ...folderParts].join('/');
    }

    getUploadBreadcrumbPath(): string { return this.currentBreadcrumbPath; }

    beforeUpload = (file: File): boolean => {
        this.file = file;
        if (!this.uploadForm.value.title) { this.uploadForm.patchValue({ title: file.name }); }
        return false;
    };

    enviarArchivo(): void {
        const tipo = this.uploadForm.value.type;
        const uploadPath = this.getUploadBreadcrumbPath();
        const brandId = this.activeBrandId;
        const subcategoryId = this.activeSubcategoryId;

        if (!brandId || !subcategoryId || !uploadPath) {
            this.message.warning('No se pudo generar el contexto de carga (brand, subcategoría y path).');
            return;
        }

        if (tipo === 'file' && !this.file) { this.message.warning('No hay archivo seleccionado.'); return; }

        this.isUploading = true;

        if (tipo === 'file') {
            const formData = new FormData();
            formData.append('file', this.file);
            formData.append('title', this.uploadForm.value.title);
            formData.append('description', this.uploadForm.value.description);
            formData.append('tags', this.uploadForm.value.tags);
            formData.append('path', uploadPath);
            formData.append('entity_id', String(brandId));
            formData.append('subcategory_id', String(subcategoryId));
            formData.append('id_country', '1');

            this.service.uploadFile(formData).pipe(
                finalize(() => {
                    this.uploadForm.reset();
                    this.uploadForm.reset();
                })
            ).subscribe({
                next: (resp: any) => { console.log('Archivo subido', resp); this.onSuccess('Archivo subido correctamente.'); },
                error: (error: any) => { console.error('Error', error); this.message.error('Error al subir el archivo.'); },
                complete: () => { this.isUploading = false; }
            });
        } else {
            const payload = {
                title: this.uploadForm.value.title,
                description: this.uploadForm.value.description || '',
                path: uploadPath + '/' + this.slugifyPathPart(this.uploadForm.value.title),
                entity_id: brandId,
                subcategory_id: subcategoryId,
                id_country: 1
            };

            this.service.createFolder(payload).pipe(
                finalize(() => {
                    this.uploadForm.reset();
                    this.uploadForm.reset();
                })
            ).subscribe({
                next: (resp: any) => { console.log('Carpeta creada', resp); this.onSuccess('Carpeta creada correctamente.'); },
                error: (error: any) => { console.error('Error', error); this.message.error('Error al crear la carpeta.'); },
                complete: () => { this.isUploading = false; }
            });
        }
    }

    private onSuccess(mensaje: string): void {
        this.modalRef.close();
        this.uploadForm.reset();
        this.message.success(mensaje);

        if (this.activeSubcategoryId) {
            // Guardar el path actual antes de recargar
            const savedTreePath = [...this.currentTreePath];
            const savedFolderTrail = [...this.fileManagerFolderTrail];

            this.loadFilesBySubcategoryKeepingLevel(savedTreePath, savedFolderTrail);
        } else {
            this.loadCurrentLevel();
        }
    }

    private loadFilesBySubcategoryKeepingLevel(
        savedTreePath: string[],
        savedFolderTrail: BreadcrumbItem[]
    ): void {
        const brandId = this.activeBrandId || this.getDepartmentIdByBrand(this.activeBrand);
        const subcategoryId = this.activeSubcategoryId;

        if (!brandId || !subcategoryId) return;

        this.endPointFilesService.getContentBySubcategory(brandId, subcategoryId, undefined).subscribe({
            next: (resp: any) => {
                const items = this.extractFilesFromContentResponse(resp);
                this.folderTreeRoot = this.buildTreeFromPathItems(items);

                console.log('Árbol reconstruido después de carga:', this.folderTreeRoot);

                // Restaurar el nivel donde estaba el usuario
                this.currentTreePath = savedTreePath;
                this.fileManagerFolderTrail = savedFolderTrail;

                this.renderCurrentTreeLevel();
            },
            error: () => {
                this.message.warning('No se pudo recargar el contenido.');
            }
        });
    }

    downloadFile(file: any): void {
        this.service.downloadFile(file.id).subscribe({
            next: (url: any) => {
                console.log(url);
                const link = document.createElement('a');
                link.href = url;
                link.download = (file?.name || 'archivo').toString();
                link.click();
            },
            error: (err: any) => { console.log(err); }
        });
    }

    // ----------------------------------------------------------------
    // Lazy preview — llamados desde el template vía (visible)
    // ----------------------------------------------------------------

    /** Carga la preview URL de un archivo del file manager cuando entra al viewport */
    loadPreviewForFile(fileId: number): void {
        const file = this.filteredFiles.find(f => f.id === fileId);
        if (!file || file.url || this.isVideoType(file.type) || this.isPdfType(file.type)) return;

        this.previewCache.getUrl(fileId).subscribe({
            next: (url: any) => {
                if (!url) return;
                file.url = url;
                this.persistUrlInTree(fileId, url);
            },
            error: () => { }
        });
    }

    /** Carga la preview URL de un archivo favorito cuando entra al viewport */
    loadPreviewForFavFile(fileId: number): void {
        const file = this.filteredFavFiles.find(f => f.id === fileId);
        if (!file || file.url || this.isVideoType(file.type) || this.isPdfType(file.type)) return;

        this.previewCache.getUrl(fileId).subscribe({
            next: (url: any) => {
                if (!url) return;
                file.url = url;
            },
            error: () => { }
        });
    }

    // ----------------------------------------------------------------
    // Tree URL helpers
    // ----------------------------------------------------------------

    /** Persiste una URL en el nodo del árbol para que sobreviva re-renders */
    private persistUrlInTree(fileId: number, url: string): void {
        if (!this.folderTreeRoot) return;
        const search = (node: FolderTreeNode): boolean => {
            const found = node.files.find(f => f.id === fileId);
            if (found) { found.url = url; return true; }
            return node.folders.some(child => search(child));
        };
        search(this.folderTreeRoot);
    }

    // ----------------------------------------------------------------
    // Pending content resolver (notificaciones)
    // ----------------------------------------------------------------

    /** Busca recursivamente el archivo en el árbol y navega hasta el nivel donde está */
    private resolvePendingContentInTree(targetId: number): boolean {
        if (!targetId || !this.folderTreeRoot) return false;

        // ya no lee this.pendingSelectContentId — viene como parámetro
        const findPath = (node: FolderTreeNode, path: string[]): string[] | null => {
            if (node.files.some(f => f.id === targetId)) return path;
            for (const child of node.folders) {
                const found = findPath(child, [...path, child.name]);
                if (found !== null) return found;
            }
            return null;
        };

        const pathToFile = findPath(this.folderTreeRoot, []);
        if (pathToFile === null) return false;

        this.currentTreePath = pathToFile;
        this.fileManagerFolderTrail = pathToFile.map((segment, idx) => ({
            label: segment,
            folderId: idx + 1
        }));
        this.refreshBreadcrumbs();

        // pendingSelectContentId ya fue limpiado en renderCurrentTreeLevel
        // así que esta llamada NO volverá a entrar al bloque de pending
        this.renderCurrentTreeLevel();

        const target = this.filteredFiles.find(f => f.id === targetId);
        if (target) {
            setTimeout(() => {
                this.selectedFile = target;

                if (!target.url && !this.isVideoType(target.type) && !this.isPdfType(target.type)) {
                    this.previewCache.getUrl(target.id).subscribe({
                        next: (url) => {
                            if (url && this.selectedFile?.id === target.id) {
                                this.selectedFile.url = url;
                                this.persistUrlInTree(target.id, url);
                                const inFiltered = this.filteredFiles.find(f => f.id === target.id);
                                if (inFiltered) inFiltered.url = url;
                            }
                        },
                        error: () => { }
                    });
                }

                this.endPointFilesService.checkFavorite(target.id).subscribe({
                    next: (resp: any) => {
                        const isFav = !!(resp?.is_favorite ?? resp?.favorite ?? resp?.data?.is_favorite ?? false);
                        if (this.selectedFile?.id === target.id) {
                            this.selectedFile.favorite = isFav;
                        }
                    },
                    error: () => { }
                });
            }, 0);
        }

        return true;
    }

    /** Carga previews de todas las imágenes del nivel actual usando el caché */
    private loadVisibleImagePreviews(): void {
        this.filteredFiles.forEach(file => {
            if (!this.isImageType(file.type) || file.url) return;

            this.previewCache.getUrl(file.id).subscribe({
                next: (url) => {
                    if (!url) return;
                    file.url = url;
                    this.persistUrlInTree(file.id, url);
                },
                error: () => { }
            });
        });
    }
}