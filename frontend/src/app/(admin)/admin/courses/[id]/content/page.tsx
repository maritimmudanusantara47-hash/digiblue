'use client';

import Icon from '@/components/Icon';
import ModalPortal from '@/components/common/ModalPortal';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import api from '@/lib/api';
import MarkdownViewer from '@/components/MarkdownViewer';
import { showSuccess, showError, showWarning, showConfirm } from '@/lib/swal';

const AestheticPdfReader = dynamic(() => import('@/components/AestheticPdfReader'), {
  ssr: false,
  loading: function LoadingPdfReader() {
    const t = useTranslations('AdminCourseContentPage');
    return (
      <div className="rounded-3xl border border-slate-800 bg-slate-950 p-12 flex flex-col items-center justify-center gap-3 text-sky-400">
        <div className="w-10 h-10 border-4 border-sky-400/20 border-t-sky-400 rounded-full animate-spin" />
        <p className="text-xs font-semibold">{t('msg_preparing_reader')}</p>
      </div>
    );
  },
});

// ─── Types ────────────────────────────────────────────────────────────────────
interface QuizOption { id: number; option_text: string; is_correct: boolean }
interface QuizQuestion { id: number; question_text: string; weight_score: number; options: QuizOption[] }
interface ContentAttachment {
  id: string;
  category: 'case_study_brief' | 'template' | 'example_guide' | 'additional';
  title: string;
  file_name: string;
  file_path: string;
  url: string;
  file_size?: number;
  file_size_formatted?: string;
  extension?: string;
  created_at?: string;
}

interface Content {
  id: number;
  content_type: string;
  title: string;
  file_path: string | null;
  attachments?: ContentAttachment[] | null;
  embed_url: string | null;
  instruction_text: string | null;
  content_body?: string | null;
  max_score: number;
  order_index: number;
  quiz_questions?: QuizQuestion[];
}
interface Section { id: number; title: string; order_index: number; contents: Content[] }
interface CourseDetail {
  id: number; title: string; slug: string;
  sections: Section[];
}

const TYPE_META: Record<string, { icon: string; label: string; color: string }> = {
  pdf_module: { icon: 'file-multiple', label: 'Learning Module', color: 'blue' },
  video_embed: { icon: 'camera-movie-1', label: 'Video Lecture', color: 'purple' },
  mcq_quiz: { icon: 'pen-to-square', label: 'Multiple-Choice Examination', color: 'amber' },
  essay_task: { icon: 'pencil-1', label: 'Case-Study Essay Submission', color: 'teal' },
  oral_video_task: { icon: 'camera-movie-1', label: 'Oral Video Exam', color: 'rose' },
  critical_thinking: { icon: 'bulb-2', label: 'Critical Thinking Exam', color: 'indigo' },
  field_study: { icon: 'water-drop-1', label: 'Training Course (Field Study)', color: 'emerald' },
  essay_presentation: { icon: 'pen-to-square', label: 'Essay Presentation', color: 'indigo' },
};

export default function AdminCourseContentPage() {
  const t = useTranslations('AdminCourseContentPage');
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const courseId = Number(params.id);

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'content' | 'quiz'>('overview');

  // Content being managed
  const [selectedContent, setSelectedContent] = useState<Content | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<Set<number>>(new Set());

  const toggleSectionCollapse = (sectionId: number) => {
    setCollapsedSections(prev => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  };

  // PDF Upload & Preview
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [previewPdfTitle, setPreviewPdfTitle] = useState('');

  useEffect(() => {
    if (previewPdfUrl) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [previewPdfUrl]);

  // Multi-attachment state for case study
  const [uploadingAttachmentCat, setUploadingAttachmentCat] = useState<string | null>(null);
  const [newAdditionalTitle, setNewAdditionalTitle] = useState('');
  const [showAddAdditionalForm, setShowAddAdditionalForm] = useState(false);
  const additionalFileInputRef = useRef<HTMLInputElement>(null);

  // Edit title & metadata
  const [editTitle, setEditTitle] = useState('');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [savingTitle, setSavingTitle] = useState(false);

  // Edit instruction text
  const [editInstruction, setEditInstruction] = useState('');
  const [editContentBody, setEditContentBody] = useState('');
  const [bodyTab, setBodyTab] = useState<'editor' | 'preview'>('editor');
  const [editEmbedUrl, setEditEmbedUrl] = useState('');
  const [instructionTab, setInstructionTab] = useState<'editor' | 'preview'>('editor');
  const [savingContent, setSavingContent] = useState(false);

  // References and helper for smart markdown formatting (wrap selected text or insert at cursor)
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const instructionTextareaRef = useRef<HTMLTextAreaElement>(null);

  const insertMarkdown = (
    target: 'body' | 'instruction',
    prefix: string,
    suffix: string = '',
    defaultText: string = ''
  ) => {
    const isBody = target === 'body';
    const textarea = isBody ? bodyTextareaRef.current : instructionTextareaRef.current;
    const currentVal = isBody ? editContentBody : editInstruction;
    const setter = isBody ? setEditContentBody : setEditInstruction;

    if (!textarea) {
      setter(prev => (prev ? `${prev}\n${prefix}${defaultText}${suffix}` : `${prefix}${defaultText}${suffix}`));
      return;
    }

    // Preserve scroll positions
    const savedScrollTop = textarea.scrollTop;
    const savedWindowY = typeof window !== 'undefined' ? window.scrollY : 0;

    const start = textarea.selectionStart ?? 0;
    const end = textarea.selectionEnd ?? 0;
    const selectedText = currentVal.substring(start, end);
    const textToInsert = selectedText || defaultText;
    const replacement = `${prefix}${textToInsert}${suffix}`;

    const newVal = currentVal.substring(0, start) + replacement + currentVal.substring(end);
    setter(newVal);

    requestAnimationFrame(() => {
      if (!textarea) return;
      textarea.focus({ preventScroll: true });
      const newStart = start + prefix.length;
      const newEnd = newStart + textToInsert.length;
      textarea.setSelectionRange(newStart, newEnd);
      textarea.scrollTop = savedScrollTop;
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: savedWindowY, behavior: 'instant' as ScrollBehavior });
      }
    });
  };

  // ─── Image Insertion Modal (Upload Lokal & URL) ──────────────────────────
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [imageModalTarget, setImageModalTarget] = useState<'body' | 'instruction'>('body');
  const [imageTab, setImageTab] = useState<'upload' | 'url'>('upload');
  const [localImageFile, setLocalImageFile] = useState<File | null>(null);
  const [localImagePreview, setLocalImagePreview] = useState<string | null>(null);
  const [imageAltText, setImageAltText] = useState('');
  const [webImageUrl, setWebImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const quickBodyImageRef = useRef<HTMLInputElement>(null);
  const quickInstructionImageRef = useRef<HTMLInputElement>(null);

  const openImageModal = (target: 'body' | 'instruction') => {
    setImageModalTarget(target);
    setImageModalOpen(true);
    setLocalImageFile(null);
    setLocalImagePreview(null);
    setImageAltText('');
    setWebImageUrl('');
    setImageTab('upload');
  };

  const handleSelectLocalImage = (file: File | null) => {
    if (!file) return;
    setLocalImageFile(file);
    const preview = URL.createObjectURL(file);
    setLocalImagePreview(preview);
    if (!imageAltText) {
      const nameWithoutExt = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
      setImageAltText(nameWithoutExt);
    }
  };

  const handleInsertImage = async () => {
    if (imageTab === 'upload') {
      if (!localImageFile) {
        showWarning('Pilih Gambar', t('err_select_image'));
        return;
      }
      setUploadingImage(true);
      const formData = new FormData();
      formData.append('image', localImageFile);
      try {
        const res = await api.post('/admin/contents/upload-image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        const backendBase = (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api/v1')
          .replace(/\/api\/v1\/?$/, '')
          .replace(/\/api\/?$/, '');
        const fullImgUrl = res.data.file_path ? `${backendBase}/storage/${res.data.file_path}` : res.data.url;
        const alt = imageAltText.trim() || t('alt_module_illustration');
        insertMarkdown(imageModalTarget, `\n![${alt}](${fullImgUrl})\n`, '', '');
        setImageModalOpen(false);
      } catch (err: unknown) {
        const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
        showError('Gagal Mengunggah', msg ?? t('err_upload_image'));
      } finally {
        setUploadingImage(false);
      }
    } else {
      if (!webImageUrl.trim()) {
        showWarning('URL Gambar Kosong', t('err_no_image_url'));
        return;
      }
      const alt = imageAltText.trim() || t('alt_module_illustration');
      insertMarkdown(imageModalTarget, `\n![${alt}](${webImageUrl.trim()})\n`, '', '');
      setImageModalOpen(false);
    }
  };

  const handleQuickImageSelect = async (e: React.ChangeEvent<HTMLInputElement>, target: 'body' | 'instruction') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('image', file);
    try {
      const res = await api.post('/admin/contents/upload-image', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const backendBase = (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api/v1')
        .replace(/\/api\/v1\/?$/, '')
        .replace(/\/api\/?$/, '');
      const fullImgUrl = res.data.file_path ? `${backendBase}/storage/${res.data.file_path}` : res.data.url;
      const alt = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
      insertMarkdown(target, `\n![${alt}](${fullImgUrl})\n`, '', '');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Mengunggah', msg ?? t('err_upload_image'));
    } finally {
      e.target.value = '';
    }
  };

  // Quiz Questions
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [quizLoading, setQuizLoading] = useState(false);
  const [showAddQuestion, setShowAddQ] = useState(false);
  const [editingQuestion, setEditingQ] = useState<QuizQuestion | null>(null);

  const fetchCourse = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/admin/courses/${courseId}`);
      setCourse(res.data.data);
    } catch {
      showError('Gagal Memuat Kursus', t('err_load_course'));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => { fetchCourse(); }, [fetchCourse]);

  const loadQuizQuestions = async (contentId: number) => {
    setQuizLoading(true);
    try {
      const res = await api.get(`/admin/contents/${contentId}/questions`);
      setQuestions(res.data.data ?? []);
    } catch {
      setQuestions([]);
    } finally {
      setQuizLoading(false);
    }
  };

  const selectContent = (content: Content) => {
    setSelectedContent(content);
    setEditTitle(content.title);
    setIsEditingTitle(false);
    setEditInstruction(content.instruction_text ?? '');
    setEditContentBody(content.content_body ?? '');
    setEditEmbedUrl(content.embed_url ?? '');
    setUploadFile(null);
    setShowAddQ(false);
    setEditingQ(null);
    if (content.content_type === 'mcq_quiz') {
      setActiveTab('quiz');
      loadQuizQuestions(content.id);
    } else {
      setActiveTab('content');
    }
  };

  // ─── Add / Delete Content & Section States ──────────────────────────────────
  const [isAddContentModalOpen, setIsAddContentModalOpen] = useState(false);
  const [targetSectionId, setTargetSectionId] = useState<number | null>(null);
  const [newContentTitle, setNewContentTitle] = useState('');
  const [newContentType, setNewContentType] = useState<Content['content_type']>('pdf_module');
  const [newContentInstruction, setNewContentInstruction] = useState('');
  const [savingNewContent, setSavingNewContent] = useState(false);

  const [isAddSectionModalOpen, setIsAddSectionModalOpen] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [savingNewSection, setSavingNewSection] = useState(false);

  const openAddContentModal = (sectionId?: number) => {
    if (sectionId) {
      setTargetSectionId(sectionId);
    } else if (course?.sections && course.sections.length > 0) {
      setTargetSectionId(course.sections[0].id);
    }
    setNewContentTitle('');
    setNewContentType('pdf_module');
    setNewContentInstruction('');
    setIsAddContentModalOpen(true);
  };

  const handleCreateContent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContentTitle.trim()) {
      showWarning('Perhatian', 'Judul materi wajib diisi.');
      return;
    }
    if (!targetSectionId) {
      showWarning('Perhatian', 'Pilih bab/seksi materi terlebih dahulu.');
      return;
    }
    setSavingNewContent(true);
    try {
      const res = await api.post(`/admin/sections/${targetSectionId}/contents`, {
        title: newContentTitle.trim(),
        content_type: newContentType,
        instruction_text: newContentInstruction.trim() || null,
      });
      showSuccess('Berhasil!', 'Materi baru berhasil ditambahkan ke kelas.');
      setIsAddContentModalOpen(false);
      setNewContentTitle('');
      setNewContentInstruction('');
      const updatedCourseRes = await api.get(`/admin/courses/${courseId}`);
      setCourse(updatedCourseRes.data.data);
      if (res.data?.data) {
        selectContent(res.data.data);
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Menambahkan', msg ?? 'Gagal menambahkan materi baru.');
    } finally {
      setSavingNewContent(false);
    }
  };

  const handleDeleteContent = async (contentToDelete?: Content) => {
    const target = contentToDelete ?? selectedContent;
    if (!target) return;

    const confirmed = await showConfirm(
      'Hapus Materi Ini?',
      `Apakah Anda yakin ingin menghapus "${target.title}" dari kelas? Seluruh data nilai dan materi terkait akan dihapus secara permanen.`,
      'Ya, Hapus Materi'
    );

    if (!confirmed) return;

    try {
      await api.delete(`/admin/contents/${target.id}`);
      showSuccess('Berhasil!', `Materi "${target.title}" berhasil dihapus.`);
      if (selectedContent?.id === target.id) {
        setSelectedContent(null);
      }
      const updatedCourseRes = await api.get(`/admin/courses/${courseId}`);
      setCourse(updatedCourseRes.data.data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Menghapus', msg ?? 'Gagal menghapus materi.');
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSectionTitle.trim()) {
      showWarning('Perhatian', 'Judul bab/seksi wajib diisi.');
      return;
    }
    setSavingNewSection(true);
    try {
      await api.post(`/admin/courses/${courseId}/sections`, {
        title: newSectionTitle.trim(),
      });
      showSuccess('Berhasil!', 'Bab/Seksi baru berhasil ditambahkan.');
      setIsAddSectionModalOpen(false);
      setNewSectionTitle('');
      const updatedCourseRes = await api.get(`/admin/courses/${courseId}`);
      setCourse(updatedCourseRes.data.data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Menambahkan', msg ?? 'Gagal menambahkan bab baru.');
    } finally {
      setSavingNewSection(false);
    }
  };

  const handleDeleteSection = async (sectionId: number, sectionTitle: string) => {
    const confirmed = await showConfirm(
      'Hapus Bab/Seksi Ini?',
      `Apakah Anda yakin ingin menghapus "${sectionTitle}" beserta seluruh materi di dalamnya?`,
      'Ya, Hapus Bab'
    );
    if (!confirmed) return;

    try {
      await api.delete(`/admin/courses/${courseId}/sections/${sectionId}`);
      showSuccess('Berhasil!', `Bab "${sectionTitle}" berhasil dihapus.`);
      setSelectedContent(null);
      const updatedCourseRes = await api.get(`/admin/courses/${courseId}`);
      setCourse(updatedCourseRes.data.data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Menghapus', msg ?? 'Gagal menghapus bab.');
    }
  };

  const handleUploadPDF = async (fileParam?: File | null) => {
    const targetFile = fileParam ?? uploadFile;
    if (!targetFile || !selectedContent) return;
    setUploading(true);
    const formData = new FormData();
    formData.append('file', targetFile);
    try {
      const res = await api.post(`/admin/contents/${selectedContent.id}/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const newPath = res.data?.data?.file_path ?? res.data?.file_path;
      if (newPath) {
        setSelectedContent(prev => prev ? { ...prev, file_path: newPath } : null);
      }
      showSuccess('Berhasil!', t('succ_upload_pdf'));
      setUploadFile(null);
      fetchCourse();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Mengunggah', msg ?? t('err_upload_pdf'));
    } finally {
      setUploading(false);
    }
  };

  const handleUploadAttachment = async (file: File, category: 'case_study_brief' | 'template' | 'example_guide' | 'additional', title?: string) => {
    if (!selectedContent) return;
    setUploadingAttachmentCat(category);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', category);
    if (title && title.trim()) {
      formData.append('title', title.trim());
    }
    try {
      const res = await api.post(`/admin/contents/${selectedContent.id}/attachments`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const updatedContent = res.data.data;
      setSelectedContent(updatedContent);
      setCourse(prev => {
        if (!prev) return null;
        return {
          ...prev,
          sections: prev.sections.map(sec => ({
            ...sec,
            contents: sec.contents.map(c => c.id === updatedContent.id ? updatedContent : c)
          }))
        };
      });
      setNewAdditionalTitle('');
      setShowAddAdditionalForm(false);
      showSuccess('Berhasil!', 'Berkas lampiran berhasil diunggah.');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Mengunggah', msg ?? 'Gagal mengunggah berkas.');
    } finally {
      setUploadingAttachmentCat(null);
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!selectedContent) return;
    const confirmed = await showConfirm(
      'Hapus Berkas?',
      'Apakah Anda yakin ingin menghapus berkas lampiran ini?',
      'Ya, Hapus',
      true
    );
    if (!confirmed) return;
    try {
      const res = await api.delete(`/admin/contents/${selectedContent.id}/attachments/${attachmentId}`);
      const updatedContent = res.data.data;
      setSelectedContent(updatedContent);
      setCourse(prev => {
        if (!prev) return null;
        return {
          ...prev,
          sections: prev.sections.map(sec => ({
            ...sec,
            contents: sec.contents.map(c => c.id === updatedContent.id ? updatedContent : c)
          }))
        };
      });
      showSuccess('Berhasil!', 'Berkas lampiran berhasil dihapus.');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Menghapus', msg ?? 'Gagal menghapus berkas.');
    }
  };

  const handleQuickSaveTitle = async () => {
    if (!selectedContent) return;
    if (!editTitle.trim()) {
      showWarning('Perhatian', 'Judul modul tidak boleh kosong.');
      return;
    }
    setSavingTitle(true);
    try {
      const res = await api.patch(`/admin/contents/${selectedContent.id}`, {
        title: editTitle.trim(),
      });
      const updated = res.data.data;
      setSelectedContent(updated);
      setCourse(prev => {
        if (!prev) return null;
        return {
          ...prev,
          sections: prev.sections.map(sec => ({
            ...sec,
            contents: sec.contents.map(c => c.id === updated.id ? updated : c)
          }))
        };
      });
      setIsEditingTitle(false);
      showSuccess('Berhasil!', 'Nama modul berhasil diperbarui.');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Memperbarui', msg ?? 'Gagal memperbarui nama modul.');
    } finally {
      setSavingTitle(false);
    }
  };

  const handleSaveContent = async () => {
    if (!selectedContent) return;
    if (!editTitle.trim()) {
      showWarning('Perhatian', 'Judul modul tidak boleh kosong.');
      return;
    }
    setSavingContent(true);
    try {
      // Jika ada berkas PDF baru yang dipilih, unggah terlebih dahulu sebelum menyimpan metadata modul
      if (uploadFile && selectedContent.content_type === 'pdf_module') {
        const formData = new FormData();
        formData.append('file', uploadFile);
        await api.post(`/admin/contents/${selectedContent.id}/upload`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        setUploadFile(null);
      }

      const res = await api.patch(`/admin/contents/${selectedContent.id}`, {
        title: editTitle.trim(),
        instruction_text: editInstruction || null,
        content_body: editContentBody || null,
        embed_url: editEmbedUrl || null,
      });
      const updated = res.data.data;
      setSelectedContent(updated);
      setCourse(prev => {
        if (!prev) return null;
        return {
          ...prev,
          sections: prev.sections.map(sec => ({
            ...sec,
            contents: sec.contents.map(c => c.id === updated.id ? updated : c)
          }))
        };
      });
      showSuccess('Berhasil!', t('succ_save_content'));
      fetchCourse();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Menyimpan', msg ?? t('err_save_content'));
    } finally {
      setSavingContent(false);
    }
  };

  if (loading) return (
    <div className="flex items-center justify-center py-32 gap-3 text-slate-400">
      <svg className="animate-spin h-6 w-6 text-navy" viewBox="0 0 24 24" fill="none">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
      </svg>
      {t('msg_loading')}
    </div>
  );

  if (!course) return <div className="text-center py-20 text-slate-400">{t('err_course_not_found')}</div>;

  return (
    <div className="flex flex-col h-[calc(100vh-3rem)] sm:h-[calc(100vh-4rem)] lg:h-[calc(100vh-5rem)] overflow-hidden">
      {/* Back Button + Header */}
      <div className="flex-shrink-0 mb-4">
        <button onClick={() => router.push('/admin/courses')}
          className="text-sm text-slate-500 hover:text-navy flex items-center gap-1 mb-2">
          <Icon name="arrow-left" size={16} className="mr-1.5" />{t('btn_back_to_courses')}
        </button>
        <h1 className="text-xl sm:text-2xl font-extrabold text-navy-dark leading-tight">{course.title}</h1>
        <p className="text-slate-500 text-xs sm:text-sm mt-0.5">{t('desc_manage_course')}</p>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row gap-4 xl:gap-6 min-h-0 overflow-y-auto lg:overflow-hidden">
        {/* Sidebar: Section & Content List */}
        <aside className="w-full lg:w-64 xl:w-80 flex-shrink-0 lg:self-start">
          <div className="card p-0 overflow-hidden shadow-sm border border-slate-200 flex flex-col max-h-72 lg:max-h-[75vh]">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex-shrink-0 flex items-center justify-between">
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">{t('title_content_list')}</p>
              <button
                type="button"
                onClick={() => openAddContentModal()}
                className="btn btn-primary btn-xs text-[11px] py-1 px-2.5 flex items-center gap-1 shadow-2xs"
                title="Tambah materi baru ke kelas"
              >
                <Icon name="plus" size={12} />
                <span>Tambah Materi</span>
              </button>
            </div>
            <div className="overflow-y-auto flex-1 overscroll-contain divide-y divide-slate-100" style={{ scrollbarWidth: 'thin' }}>
              {course.sections.map(section => {
                const isCollapsed = collapsedSections.has(section.id);
                return (
                <div key={section.id}>
                  <div className="px-3 py-2 bg-slate-100/95 backdrop-blur-xs border-b border-slate-200/70 sticky top-0 z-10 flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleSectionCollapse(section.id)}
                      className="flex items-center gap-1.5 flex-1 min-w-0 text-left group cursor-pointer"
                      title={isCollapsed ? `Buka bab ${section.title}` : `Tutup bab ${section.title}`}
                    >
                      <Icon
                        name={isCollapsed ? 'chevron-right' : 'chevron-down'}
                        size={13}
                        className="text-slate-500 group-hover:text-navy shrink-0 transition-transform"
                      />
                      <p className="text-[10px] font-bold text-slate-600 group-hover:text-navy-dark uppercase tracking-wider truncate flex-1" title={section.title}>
                        {section.title}
                      </p>
                      <span className="text-[10px] font-semibold text-slate-500 bg-white/80 border border-slate-200/80 px-1.5 py-0.5 rounded-md shrink-0">
                        {section.contents.length}
                      </span>
                    </button>
                    {course.sections.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteSection(section.id, section.title)}
                        className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors shrink-0"
                        title={`Hapus bab ${section.title}`}
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    )}
                  </div>
                  {!isCollapsed && section.contents.map(content => {
                    const meta = TYPE_META[content.content_type] ?? { icon: 'flag-1', label: content.content_type };
                    const isSelected = selectedContent?.id === content.id;
                    return (
                      <div
                        key={content.id}
                        className={`group relative flex items-center border-b border-slate-100 transition-colors ${
                          isSelected ? 'bg-navy text-white' : 'hover:bg-slate-50 text-navy-dark'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectContent(content)}
                          className="flex-1 text-left px-4 py-3 flex items-center gap-2.5 text-sm min-w-0"
                        >
                          <Icon name={meta.icon} size={15} className="shrink-0" />
                          <span className={`flex-1 text-xs leading-snug truncate ${isSelected ? 'font-semibold' : ''}`}>
                            {content.title}
                          </span>
                          {(content.content_body || content.file_path) && (
                            <span className="text-xs opacity-70 shrink-0" title={t("title_material_filled")}>
                              <Icon name="check-circle-1" size={12} />
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteContent(content);
                          }}
                          className={`mr-2.5 p-1.5 rounded-lg transition-colors ${
                            isSelected
                              ? 'text-rose-200 hover:text-white hover:bg-rose-500/30'
                              : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                          }`}
                          title={`Hapus ${content.title}`}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                );
              })}
            </div>
            {/* Bottom button for Add Section */}
            <div className="p-2.5 bg-slate-50 border-t border-slate-200 flex-shrink-0">
              <button
                type="button"
                onClick={() => {
                  setNewSectionTitle('');
                  setIsAddSectionModalOpen(true);
                }}
                className="w-full py-1.5 px-3 text-xs font-semibold text-slate-600 hover:text-navy hover:bg-white border border-dashed border-slate-300 hover:border-navy/40 rounded-xl flex items-center justify-center gap-1.5 transition-all"
              >
                <Icon name="plus" size={12} />
                <span>Tambah Bab / Seksi Baru</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Main Panel (Scrollable Right Area) */}
        <div className="flex-1 min-w-0 h-full overflow-y-auto pr-1 pb-16" style={{ scrollbarWidth: 'thin' }}>
          {!selectedContent ? (
            <div className="card text-center py-20 text-slate-400">
              <div className="text-5xl mb-3"><Icon name="arrow-left" size={48} /></div>
              <p>{t('msg_select_content')}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {/* Content Header */}
              <div className="card flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-semibold bg-slate-100 text-slate-600 px-2.5 py-1 rounded-full flex items-center">
                    <Icon name={TYPE_META[selectedContent.content_type]?.icon ?? "flag-1"} size={16} className="mr-1.5" />
                    {TYPE_META[selectedContent.content_type]?.label ?? selectedContent.content_type}
                  </span>
                  <div className="flex items-center gap-2">
                    {!isEditingTitle && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditTitle(selectedContent.title);
                          setIsEditingTitle(true);
                        }}
                        className="btn btn-secondary btn-sm text-xs flex items-center gap-1.5 py-1 px-3 shadow-xs hover:border-slate-300"
                        title="Ubah judul modul ini"
                      >
                        <Icon name="pencil-1" size={13} />
                        <span>Ubah Nama Modul</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteContent(selectedContent)}
                      className="btn btn-sm text-xs flex items-center gap-1.5 py-1 px-3 border border-rose-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300 transition-colors shadow-2xs"
                      title="Hapus materi ini dari kelas"
                    >
                      <Icon name="trash" size={13} />
                      <span>Hapus Materi</span>
                    </button>
                  </div>
                </div>

                {isEditingTitle ? (
                  <div className="flex flex-col sm:flex-row gap-2 mt-1 animate-fadein">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleQuickSaveTitle();
                        } else if (e.key === 'Escape') {
                          setIsEditingTitle(false);
                          setEditTitle(selectedContent.title);
                        }
                      }}
                      className="form-input text-sm sm:text-base font-bold text-navy-dark flex-1 py-1.5"
                      placeholder="Masukkan judul / nama modul baru..."
                      autoFocus
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleQuickSaveTitle}
                        disabled={savingTitle || !editTitle.trim()}
                        className="btn btn-primary btn-sm text-xs py-2 px-3.5 flex items-center gap-1.5"
                      >
                        {savingTitle ? (
                          <span className="animate-spin h-3.5 w-3.5 border-2 border-white/20 border-t-white rounded-full" />
                        ) : (
                          <Icon name="check-circle-1" size={14} />
                        )}
                        Simpan
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingTitle(false);
                          setEditTitle(selectedContent.title);
                        }}
                        disabled={savingTitle}
                        className="btn btn-secondary btn-sm text-xs py-2 px-3"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                ) : (
                  <h2 className="text-lg font-extrabold text-navy-dark">{selectedContent.title}</h2>
                )}
              </div>

              {/* Content Tab */}
              {activeTab === 'content' && (
                <div className="card flex flex-col gap-5">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <h3 className="font-bold text-navy-dark flex items-center gap-1.5">
                      <Icon name="pencil-1" size={16} />
                      {t('btn_edit_content')}
                    </h3>
                  </div>

                  {/* Input Edit Judul Modul di Form */}
                  <div className="flex flex-col gap-1.5 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
                    <label className="text-xs font-bold text-navy-dark flex items-center gap-1.5">
                      <span><Icon name="document" size={14} /></span>
                      Nama / Judul Modul <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Contoh: Modul 1: Konsep Fundamental & Kerangka Operasional"
                      className="form-input text-sm font-semibold text-navy-dark bg-white"
                    />
                    <p className="text-[11px] text-slate-400">
                      Nama ini akan ditampilkan pada navigasi samping peserta dan laporan penilaian.
                    </p>
                  </div>


                  {/* ─── BERKAS MODUL SLIDE PDF UTAMA (Khusus PDF Module) ─── */}
                  {selectedContent.content_type === 'pdf_module' && (
                    <div className="bg-gradient-to-br from-slate-50 via-blue-50/20 to-slate-50 border border-slate-200 rounded-3xl p-6 flex flex-col gap-5 shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="w-8 h-8 rounded-lg bg-navy text-white flex items-center justify-center text-xs shadow-sm">
                              <Icon name="file-multiple" size={16} />
                            </span>
                            <h4 className="font-extrabold text-navy-dark text-base">
                              Berkas Modul Pembelajaran (Slide PDF)
                            </h4>
                          </div>
                          <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
                            Unggah slide presentasi materi (.pdf). Berkas ini akan otomatis ditampilkan langsung di In-App Slide Reader terproteksi (tanpa opsi download untuk peserta).
                          </p>
                        </div>
                        {selectedContent.file_path && (
                          <span className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            <Icon name="check-circle-1" size={14} className="text-emerald-600" />
                            Modul Terpasang
                          </span>
                        )}
                      </div>

                      {/* Status file yang sudah diunggah */}
                      {selectedContent.file_path ? (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center flex-shrink-0">
                              <Icon name="file-multiple" size={20} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-navy-dark truncate">
                                {selectedContent.file_path.split('/').pop()}
                              </p>
                              <p className="text-[11px] text-slate-400 font-mono truncate">
                                Penyimpanan: {selectedContent.file_path}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const backendBase = (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api/v1')
                                  .replace(/\/api\/v1\/?$/, '')
                                  .replace(/\/api\/?$/, '');
                                const rawUrl = `${backendBase}/storage/${selectedContent.file_path}`;
                                setPreviewPdfUrl(rawUrl);
                                setPreviewPdfTitle(selectedContent.title);
                              }}
                              className="btn btn-secondary btn-sm text-xs flex items-center gap-1.5 shadow-sm"
                            >
                              <Icon name="eye" size={15} />
                              {t('btn_preview_reader')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 flex items-center gap-3 text-amber-800 text-xs">
                          <Icon name="info" size={18} className="flex-shrink-0 text-amber-600" />
                          <span>Modul ini belum memiliki berkas PDF. Silakan pilih dan unggah berkas slide (.pdf) di bawah ini.</span>
                        </div>
                      )}

                      {/* Form Upload PDF (Disimpan bersamaan lewat tombol Simpan Perubahan) */}
                      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 flex flex-col gap-3">
                        <label className="text-xs font-bold text-navy-dark">
                          {selectedContent.file_path ? 'Ganti Berkas PDF:' : 'Pilih Berkas PDF Modul:'}
                        </label>

                        {!uploadFile ? (
                          <label className="border-2 border-dashed border-slate-200 hover:border-navy/40 rounded-2xl p-5 flex flex-col items-center justify-center gap-2 cursor-pointer bg-slate-50/60 hover:bg-blue-50/30 transition-all text-center group">
                            <input
                              type="file"
                              accept=".pdf"
                              onChange={e => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) setUploadFile(file);
                              }}
                              className="hidden"
                            />
                            <div className="w-11 h-11 rounded-2xl bg-blue-50 group-hover:bg-blue-100 text-navy flex items-center justify-center transition-colors">
                              <Icon name="cloud-upload" size={22} />
                            </div>
                            <div>
                              <p className="text-xs font-bold text-navy-dark">
                                {selectedContent.file_path
                                  ? 'Klik di sini untuk mengganti berkas PDF'
                                  : 'Klik di sini untuk memilih berkas PDF'}
                              </p>
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                Format .pdf &bull; Berkas akan diunggah saat Anda klik &ldquo;Simpan Perubahan&rdquo;
                              </p>
                            </div>
                          </label>
                        ) : (
                          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 flex flex-col gap-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                                  <Icon name="file-multiple" size={18} />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-navy-dark break-all" title={uploadFile.name}>
                                    {uploadFile.name}
                                  </p>
                                  <p className="text-[11px] text-emerald-700 font-medium mt-0.5">
                                    {(uploadFile.size / 1024 / 1024).toFixed(2)} MB &bull; Siap disimpan
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <label className="btn btn-secondary btn-sm text-xs cursor-pointer whitespace-nowrap">
                                  <input
                                    type="file"
                                    accept=".pdf"
                                    onChange={e => {
                                      const file = e.target.files?.[0];
                                      e.target.value = '';
                                      if (file) setUploadFile(file);
                                    }}
                                    className="hidden"
                                  />
                                  Ganti File
                                </label>
                                <button
                                  type="button"
                                  onClick={() => setUploadFile(null)}
                                  className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                  title="Batalkan pilihan file"
                                  aria-label="Batalkan pilihan file"
                                >
                                  <Icon name="xmark" size={14} />
                                </button>
                              </div>
                            </div>
                            <p className="text-[11px] text-emerald-800 bg-emerald-100/70 px-3 py-1.5 rounded-lg font-medium">
                              Klik tombol <strong>Simpan Perubahan</strong> di bawah untuk mengunggah PDF ini beserta pengaturan modul.
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Petunjuk Belajar Singkat (Opsional) */}
                      <div className="pt-2 flex flex-col gap-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <Icon name="pencil-1" size={13} className="text-slate-400" />
                            Petunjuk Belajar / Sasaran Modul (Opsional):
                          </label>
                          <span className="text-[10px] text-slate-400">Tampil sebagai banner panduan di atas Slide Reader</span>
                        </div>
                        <textarea
                          rows={3}
                          value={editInstruction}
                          onChange={e => setEditInstruction(e.target.value)}
                          placeholder="Contoh: Modul ini membahas kerangka dasar ekonomi biru dan valuasi sumber daya pesisir. Pelajari seluruh materi slide sebelum melanjutkan ke tahapan ujian."
                          className="form-input text-xs text-slate-700 bg-white leading-relaxed resize-none rounded-xl"
                        />
                      </div>
                    </div>
                  )}

                  {/* ─── Case Study & Essay Multi-Attachment Manager ─── */}
                  {selectedContent.content_type === 'essay_task' && (
                    <div className="bg-gradient-to-br from-slate-50 via-teal-50/20 to-slate-50 border border-slate-200 rounded-3xl p-6 flex flex-col gap-5 shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center text-xs shadow-sm">
                              <Icon name="folder-open" size={16} />
                            </span>
                            <h4 className="font-extrabold text-navy-dark text-base">
                              Berkas & Panduan Tugas Studi Kasus
                            </h4>
                          </div>
                          <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
                            Kelola naskah soal, template lembar kerja (.docx), contoh acuan, serta berkas pendukung tambahan yang dapat diunduh peserta.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowAddAdditionalForm(prev => !prev)}
                          className="btn btn-secondary btn-sm text-xs flex items-center gap-1.5 self-start sm:self-auto bg-white hover:bg-slate-50 border-slate-300 shadow-sm"
                        >
                          <Icon name="plus" size={14} />
                          <span>Tambah Dokumen Lain</span>
                        </button>
                      </div>

                      {/* Form Tambah Dokumen Pendukung Lain (Jika tombol diklik) */}
                      {showAddAdditionalForm && (
                        <div className="bg-white border-2 border-dashed border-teal-300 rounded-2xl p-4 flex flex-col gap-3 animate-fadein">
                          <div className="flex items-center justify-between">
                            <h5 className="text-xs font-bold text-navy-dark flex items-center gap-1.5">
                              <Icon name="plus" size={14} className="text-teal-600" />
                              Unggah Dokumen Pendukung Tambahan (Dataset Excel, Peraturan, Jurnal, dll.)
                            </h5>
                            <button
                              type="button"
                              onClick={() => setShowAddAdditionalForm(false)}
                              className="text-xs text-slate-400 hover:text-slate-600"
                            >
                              Batal
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="text-[11px] font-bold text-slate-600">Judul / Label Dokumen (Opsional)</label>
                              <input
                                type="text"
                                value={newAdditionalTitle}
                                onChange={e => setNewAdditionalTitle(e.target.value)}
                                placeholder="Contoh: Dataset Statistik Perikanan 2026"
                                className="form-input text-xs mt-1"
                              />
                            </div>
                            <div>
                              <label className="text-[11px] font-bold text-slate-600">Pilih Berkas (.pdf, .docx, .xlsx, .csv, .zip)</label>
                              <input
                                type="file"
                                ref={additionalFileInputRef}
                                accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.zip"
                                className="text-xs text-slate-600 mt-1 block w-full file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-teal-50 file:text-teal-700 hover:file:bg-teal-100 cursor-pointer"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    handleUploadAttachment(file, 'additional', newAdditionalTitle);
                                    if (additionalFileInputRef.current) additionalFileInputRef.current.value = '';
                                  }
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {/* 3 Slot Preset Dokumen Utama */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {/* 1. Naskah Soal */}
                        <AttachmentCardSlot
                          category="case_study_brief"
                          label="Naskah Soal Kasus"
                          description="Dokumen naskah soal skenario kasus (.pdf / .docx)"
                          icon="clipboard"
                          badgeText="Soal Kasus"
                          badgeBg="bg-teal-100"
                          badgeColor="text-teal-800"
                          attachment={selectedContent.attachments?.find(a => a.category === 'case_study_brief')}
                          uploading={uploadingAttachmentCat === 'case_study_brief'}
                          onUpload={(file) => handleUploadAttachment(file, 'case_study_brief')}
                          onDelete={(id) => handleDeleteAttachment(id)}
                          onPreviewPdf={(url, title) => { setPreviewPdfUrl(url); setPreviewPdfTitle(title); }}
                        />

                        {/* 2. Template Lembar Jawaban */}
                        <AttachmentCardSlot
                          category="template"
                          label="Template Lembar Jawaban"
                          description="Format lembar kerja untuk diisi peserta (.docx / .pdf)"
                          icon="pencil-1"
                          badgeText="Template Jawaban"
                          badgeBg="bg-blue-100"
                          badgeColor="text-blue-800"
                          attachment={selectedContent.attachments?.find(a => a.category === 'template')}
                          uploading={uploadingAttachmentCat === 'template'}
                          onUpload={(file) => handleUploadAttachment(file, 'template')}
                          onDelete={(id) => handleDeleteAttachment(id)}
                          onPreviewPdf={(url, title) => { setPreviewPdfUrl(url); setPreviewPdfTitle(title); }}
                        />

                        {/* 3. Contoh Pengisian / Rubrik */}
                        <AttachmentCardSlot
                          category="example_guide"
                          label="Contoh Pengisian / Acuan"
                          description="Contoh acuan pengisian atau rubrik pedoman (.pdf / .docx)"
                          icon="bulb-2"
                          badgeText="Contoh Acuan"
                          badgeBg="bg-amber-100"
                          badgeColor="text-amber-800"
                          attachment={selectedContent.attachments?.find(a => a.category === 'example_guide')}
                          uploading={uploadingAttachmentCat === 'example_guide'}
                          onUpload={(file) => handleUploadAttachment(file, 'example_guide')}
                          onDelete={(id) => handleDeleteAttachment(id)}
                          onPreviewPdf={(url, title) => { setPreviewPdfUrl(url); setPreviewPdfTitle(title); }}
                        />
                      </div>

                      {/* Berkas Pendukung Tambahan (Jika ada yang diunggah) */}
                      {(selectedContent.attachments?.filter(a => a.category === 'additional').length ?? 0) > 0 && (
                        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-3">
                          <h5 className="text-xs font-bold text-slate-500 flex items-center gap-1.5 uppercase tracking-wider">
                            <Icon name="paperclip-1" size={14} />
                            Dokumen Pendukung Tambahan ({selectedContent.attachments?.filter(a => a.category === 'additional').length})
                          </h5>
                          <div className="flex flex-col gap-2">
                            {selectedContent.attachments?.filter(a => a.category === 'additional').map(att => (
                              <div key={att.id} className="flex items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                                <div className="flex items-center gap-3 min-w-0">
                                  <span className="w-8 h-8 rounded-lg bg-teal-100 text-teal-800 font-bold text-[10px] flex items-center justify-center uppercase flex-shrink-0">
                                    {att.extension || 'file'}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-navy-dark truncate">{att.title}</p>
                                    <p className="text-[11px] text-slate-400 truncate">{att.file_name} • {att.file_size_formatted || ''}</p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 flex-shrink-0">
                                  <a
                                    href={`${(process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api/v1').replace(/\/api\/v1\/?$/, '').replace(/\/api\/?$/, '')}/storage/${att.file_path}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    download={att.file_name}
                                    className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 flex items-center gap-1 transition-colors"
                                  >
                                    <Icon name="download" size={13} />
                                    <span>Unduh</span>
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAttachment(att.id)}
                                    className="px-2 py-1.5 hover:bg-rose-50 border border-transparent hover:border-rose-200 text-rose-500 rounded-lg text-xs transition-colors"
                                    title="Hapus berkas ini"
                                  >
                                    <Icon name="trash-1" size={13} />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ─── Critical Thinking Assignment Manager (Single PDF Upload) ─── */}
                  {selectedContent.content_type === 'critical_thinking' && (
                    <div className="bg-gradient-to-br from-slate-50 via-teal-50/20 to-slate-50 border border-slate-200 rounded-3xl p-6 flex flex-col gap-5 shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center text-xs shadow-sm">
                              <Icon name="bulb-2" size={16} />
                            </span>
                            <h4 className="font-extrabold text-navy-dark text-base">
                              Naskah Soal Critical Thinking Assignment
                            </h4>
                          </div>
                          <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
                            Unggah 1 dokumen naskah soal resmi (.pdf / .docx) yang memuat latar belakang studi kasus dan 15 butir pertanyaan analitis untuk peserta.
                          </p>
                        </div>
                      </div>

                      {/* Single Slot Dokumen Naskah Soal (.pdf / .docx) */}
                      <div className="max-w-md">
                        <AttachmentCardSlot
                          category="case_study_brief"
                          label="Dokumen Naskah Soal Kasus (PDF / Word)"
                          description="Unggah 1 berkas naskah soal resmi skenario paus pilot (.pdf / .docx) untuk diunduh / dibaca peserta."
                          icon="clipboard"
                          badgeText="Naskah Soal Kasus"
                          badgeBg="bg-teal-100"
                          badgeColor="text-teal-800"
                          attachment={selectedContent.attachments?.find(a => a.category === 'case_study_brief')}
                          uploading={uploadingAttachmentCat === 'case_study_brief'}
                          onUpload={(file) => handleUploadAttachment(file, 'case_study_brief')}
                          onDelete={(id) => handleDeleteAttachment(id)}
                          onPreviewPdf={(url, title) => { setPreviewPdfUrl(url); setPreviewPdfTitle(title); }}
                        />
                      </div>
                    </div>
                  )}

                  {/* ─── Oral Video Exam Manager ─── */}
                  {selectedContent.content_type === 'oral_video_task' && (
                    <div className="bg-gradient-to-br from-slate-50 via-rose-50/20 to-slate-50 border border-slate-200 rounded-3xl p-6 flex flex-col gap-5 shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="w-8 h-8 rounded-lg bg-rose-600 text-white flex items-center justify-center text-xs shadow-sm">
                              <Icon name="camera-movie-1" size={16} />
                            </span>
                            <h4 className="font-extrabold text-navy-dark text-base">
                              Berkas & Panduan Ujian Lisan (Oral Exam)
                            </h4>
                          </div>
                          <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
                            Unggah dokumen naskah soal skenario kasus (.pdf / .docx) yang menjadi bahan acuan presentasi lisan peserta. Peserta akan mengumpulkan tugas dalam bentuk rekaman video via tautan link (Google Drive / YouTube).
                          </p>
                        </div>
                      </div>

                      {/* Info Ketentuan Tugas Video */}
                      <div className="bg-white/90 border border-rose-200/80 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                            <Icon name="camera-movie-1" size={20} />
                          </div>
                          <div>
                            <p className="font-bold text-navy-dark">Ketentuan Pengumpulan Peserta</p>
                            <p className="text-slate-500 text-[11px] mt-0.5">
                              Peserta mengumpulkan tautan video rekaman berdurasi 3–5 menit via Google Drive atau YouTube (Bahasa Indonesia / Inggris).
                            </p>
                          </div>
                        </div>
                        <span className="px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wide bg-rose-100 text-rose-800 shrink-0">
                          Tugas Video
                        </span>
                      </div>

                      {/* Single Slot Dokumen Soal Kasus (.pdf / .docx) */}
                      <div className="max-w-md">
                        <AttachmentCardSlot
                          category="case_study_brief"
                          label="Dokumen Naskah Soal Kasus"
                          description="Unggah berkas soal skenario studi kasus (.pdf / .docx) untuk diunduh / dibaca peserta."
                          icon="clipboard"
                          badgeText="Naskah Soal"
                          badgeBg="bg-rose-100"
                          badgeColor="text-rose-800"
                          attachment={selectedContent.attachments?.find(a => a.category === 'case_study_brief')}
                          uploading={uploadingAttachmentCat === 'case_study_brief'}
                          onUpload={(file) => handleUploadAttachment(file, 'case_study_brief')}
                          onDelete={(id) => handleDeleteAttachment(id)}
                          onPreviewPdf={(url, title) => { setPreviewPdfUrl(url); setPreviewPdfTitle(title); }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Field Study: admin note */}
                  {selectedContent.content_type === 'field_study' && (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5">
                      <p className="font-semibold text-emerald-800 text-sm mb-2"><Icon name="water-drop-1" size={16} className="mr-1.5" />Training Course (Field Study)</p>
                      <p className="text-xs text-emerald-700 leading-relaxed">
                        {t('desc_field_study')}
                      </p>
                    </div>
                  )}

                  {/* Video URL (for video_embed) */}
                  {selectedContent.content_type === 'video_embed' && (
                    <div className="flex flex-col gap-2">
                      <label className="text-sm font-bold text-navy-dark"><Icon name="camera-movie-1" size={16} className="mr-1.5" />{t('lbl_video_url')}</label>
                      <input type="url" value={editEmbedUrl} onChange={e => setEditEmbedUrl(e.target.value)}
                        placeholder="https://www.youtube.com/watch?v=..."
                        className="form-input" />
                    </div>
                  )}

                  {/* Instruction Text / Essay Markdown Prompt (for non-pdf_module types) */}
                  {selectedContent.content_type !== 'pdf_module' && (
                    <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="text-sm font-bold text-navy-dark">
                          <Icon name="clipboard" size={16} className="mr-1.5" />
                          {selectedContent.content_type === 'oral_video_task'
                            ? 'Petunjuk Pengerjaan & Naskah Soal Oral Exam (Format Markdown)'
                            : selectedContent.content_type === 'critical_thinking'
                            ? 'Naskah Soal & Panduan Critical Thinking (Format Markdown)'
                            : selectedContent.content_type === 'essay_presentation'
                            ? 'Petunjuk Pengerjaan Essay Presentation (Format Markdown)'
                            : selectedContent.content_type === 'essay_task'
                            ? t('lbl_essay_prompt')
                            : t('lbl_instruction_text')}
                        </label>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {selectedContent.content_type === 'oral_video_task'
                            ? 'Teks ini tampil sebagai petunjuk pengerjaan dan ringkasan studi kasus bagi peserta.'
                            : selectedContent.content_type === 'critical_thinking'
                            ? 'Teks ini memuat rincian studi kasus paus pilot di Rote 2026 dan 15 butir pertanyaan analitis (Bagian A–E) bagi peserta.'
                            : selectedContent.content_type === 'essay_presentation'
                            ? 'Teks ini tampil sebagai petunjuk pengerjaan untuk peserta. Di sisi peserta akan tersedia form pengumpulan file, link, dan catatan.'
                            : t('desc_instruction_text')}
                        </p>
                      </div>
                      <div className="flex gap-1 bg-slate-100 p-1 rounded-xl">
                        <button type="button" onClick={() => setInstructionTab('editor')}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${instructionTab === 'editor' ? 'bg-white text-navy shadow-sm' : 'text-slate-500 hover:text-navy'}`}>
                          <Icon name="pencil-1" size={16} className="mr-1.5" />{t('tab_markdown_editor')}
                        </button>
                        <button type="button" onClick={() => setInstructionTab('preview')}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${instructionTab === 'preview' ? 'bg-white text-navy shadow-sm' : 'text-slate-500 hover:text-navy'}`}>
                          <Icon name="eye" size={16} className="mr-1.5" />{t('tab_preview')}
                        </button>
                      </div>
                    </div>

                    {instructionTab === 'editor' ? (
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 p-2 rounded-xl border border-slate-200 text-xs">
                          <span className="text-[11px] font-bold text-slate-400 mr-1 uppercase">{t('lbl_format')}</span>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertMarkdown('instruction', '\n# ', '\n', t('lbl_question_title'))}
                            className="px-2 py-0.5 bg-white hover:bg-navy hover:text-white rounded border border-slate-200 text-slate-700 font-bold transition-colors"
                            title={t("title_h1")}
                          >
                            H1
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertMarkdown('instruction', '\n## ', '\n', t('lbl_h2'))}
                            className="px-2 py-0.5 bg-white hover:bg-navy hover:text-white rounded border border-slate-200 text-slate-700 font-bold transition-colors"
                            title={t("title_h2")}
                          >
                            H2
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertMarkdown('instruction', '**', '**', t('lbl_bold'))}
                            className="px-2 py-0.5 bg-white hover:bg-navy hover:text-white rounded border border-slate-200 text-slate-700 font-bold transition-colors"
                            title={t("title_bold")}
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertMarkdown('instruction', '*', '*', t('lbl_italic'))}
                            className="px-2 py-0.5 bg-white hover:bg-navy hover:text-white rounded border border-slate-200 text-slate-700 italic font-semibold transition-colors"
                            title={t("title_italic")}
                          >
                            I
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertMarkdown('instruction', '\n- ', '\n', t('lbl_instruction_point'))}
                            className="px-2 py-0.5 bg-white hover:bg-navy hover:text-white rounded border border-slate-200 text-slate-700 font-medium transition-colors"
                            title={t("title_bullet")}
                          >
                            • List
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertMarkdown('instruction', '\n1. ', '\n', t('lbl_instruction_step'))}
                            className="px-2 py-0.5 bg-white hover:bg-navy hover:text-white rounded border border-slate-200 text-slate-700 font-medium transition-colors"
                            title={t("title_number")}
                          >
                            {t('lbl_btn_number')}
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertMarkdown('instruction', '\n> ', '\n', t('lbl_important_note'))}
                            className="px-2 py-0.5 bg-white hover:bg-navy hover:text-white rounded border border-slate-200 text-slate-700 font-medium transition-colors"
                            title={t("title_quote")}
                          >
                            &ldquo; Quote
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => openImageModal('instruction')}
                            className="px-2 py-0.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 rounded font-bold flex items-center gap-1 transition-colors"
                            title={t("title_insert_image_btn")}
                          >
                            <Icon name="camera-movie-1" size={12} />
                            {t('btn_image')}
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => quickInstructionImageRef.current?.click()}
                            className="px-2 py-0.5 bg-blue-50 hover:bg-navy hover:text-white border border-blue-200 rounded text-navy font-bold flex items-center gap-1 transition-colors"
                            title={t("title_quick_upload_inst")}
                          >
                            <Icon name="upload-1" size={12} />
                            {t('btn_upload_local')}
                          </button>
                          <input
                            type="file"
                            ref={quickInstructionImageRef}
                            accept="image/*"
                            className="hidden"
                            onChange={e => handleQuickImageSelect(e, 'instruction')}
                          />
                        </div>

                        <textarea ref={instructionTextareaRef} rows={10} value={editInstruction} onChange={e => setEditInstruction(e.target.value)}
                          placeholder={selectedContent.content_type === 'oral_video_task' ? 'Tuliskan petunjuk pengerjaan ujian oral exam dan naskah skenario kasus di sini...' : t("ph_essay_prompt")}
                          className="form-input font-mono text-xs leading-relaxed resize-y" />
                      </div>
                    ) : (
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 min-h-[200px] max-h-[500px] overflow-y-auto">
                        {editInstruction ? (
                          <MarkdownViewer content={editInstruction} />
                        ) : (
                          <p className="text-xs text-slate-400 italic">{t('empty_instruction')}</p>
                        )}
                      </div>
                    )}
                    </div>
                  )}

                  <button onClick={handleSaveContent} disabled={savingContent}
                    className="btn btn-primary self-start">
                    {savingContent ? t('btn_saving') : <><Icon name="floppy-disk-1" size={16} className="mr-1.5" />{t('btn_save_changes')}</>}
                  </button>
                </div>
              )}

              {/* Quiz Tab */}
              {activeTab === 'quiz' && selectedContent.content_type === 'mcq_quiz' && (
                <QuizManager
                  contentId={selectedContent.id}
                  questions={questions}
                  loading={quizLoading}
                  onRefresh={() => loadQuizQuestions(selectedContent.id)}
                  showAdd={showAddQuestion}
                  setShowAdd={setShowAddQ}
                  editingQ={editingQuestion}
                  setEditingQ={setEditingQ}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* ─── PDF Preview Modal ────────────────────────────────────────── */}
      {previewPdfUrl && (
        <ModalPortal>
          <div 
            className="fixed inset-0 z-[100] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 animate-fadein"
            onClick={() => setPreviewPdfUrl(null)}
          >
            <div 
              className="bg-slate-950 border border-slate-800 rounded-2xl sm:rounded-3xl w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden shadow-2xl animate-fadeup"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header Modal */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-900 text-white flex-shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-sky-400"><Icon name="book-1" size={18} /></span>
                  <span className="font-bold text-sm truncate">{t('lbl_admin_reader_preview')} {previewPdfTitle}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewPdfUrl(null)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition text-xs font-bold flex items-center gap-1.5"
                >
                  <Icon name="xmark" size={15} /> {t('btn_close')}
                </button>
              </div>

              {/* PDF Viewer Body */}
              <div className="flex-1 min-h-0 overflow-hidden p-2 bg-slate-900/50">
                <AestheticPdfReader
                  url={previewPdfUrl}
                  title={previewPdfTitle}
                  allowDownload={true}
                  height="100%"
                />
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
      {/* ─── Image Insertion Modal (Upload Lokal & URL) ──────────────────── */}
      {imageModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto animate-fadeup p-6 sm:p-7 relative my-auto border border-slate-100">
            {/* Header */}
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl border border-slate-200/90 bg-slate-50 flex items-center justify-center text-slate-500 shrink-0">
                  <Icon name="image-1" size={18} />
                </div>
                <h2 className="text-base sm:text-lg font-bold text-[#00162d] leading-tight">{t('title_insert_image')}</h2>
              </div>
              <button
                type="button"
                onClick={() => setImageModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer p-1"
                aria-label="Tutup"
              >
                <Icon name="xmark" size={16} />
              </button>
            </div>

            <div className="flex flex-col gap-4">
              {/* Source Tab Toggle */}
              <div className="flex bg-slate-100 p-1 rounded-full gap-1">
                <button
                  type="button"
                  onClick={() => setImageTab('upload')}
                  className={`flex-1 py-1.5 rounded-full text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${imageTab === 'upload' ? 'bg-white text-navy shadow-sm' : 'text-slate-500 hover:text-navy'
                    }`}
                >
                  <Icon name="upload-1" size={14} />
                  {t('tab_upload_computer')}
                </button>
                <button
                  type="button"
                  onClick={() => setImageTab('url')}
                  className={`flex-1 py-1.5 rounded-full text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${imageTab === 'url' ? 'bg-white text-navy shadow-sm' : 'text-slate-500 hover:text-navy'
                    }`}
                >
                  <Icon name="link-2-angular-right" size={14} />
                  {t('tab_url_image')}
                </button>
              </div>

              {/* Tab 1: Upload Lokal */}
              {imageTab === 'upload' ? (
                <div className="flex flex-col gap-3">
                  <label className="border-2 border-dashed border-slate-200 hover:border-navy/40 rounded-2xl p-5 flex flex-col items-center justify-center gap-2 cursor-pointer bg-slate-50/50 hover:bg-slate-50 transition-colors">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                      onChange={e => handleSelectLocalImage(e.target.files?.[0] ?? null)}
                      className="hidden"
                    />
                    {localImagePreview ? (
                      <div className="flex flex-col items-center gap-2 w-full">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={localImagePreview}
                          alt={t("alt_preview")}
                          className="max-h-44 rounded-xl border border-slate-200 object-contain shadow-sm"
                        />
                        <span className="text-[11px] font-semibold text-navy hover:underline">
                          {t('btn_change_image')} ({localImageFile?.name})
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="w-12 h-12 rounded-2xl bg-blue-50 text-navy flex items-center justify-center text-xl">
                          <Icon name="cloud-upload" size={24} />
                        </div>
                        <div className="text-center">
                          <p className="text-xs font-bold text-navy-dark">{t('btn_click_image')}</p>
                          <p className="text-[11px] text-slate-400 mt-0.5">{t('lbl_format')} {t('lbl_image_format_allowed')}</p>
                        </div>
                      </>
                    )}
                  </label>
                </div>
              ) : (
                /* Tab 2: URL */
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-navy-dark">{t('lbl_internet_url')}</label>
                  <input
                    type="url"
                    value={webImageUrl}
                    onChange={e => setWebImageUrl(e.target.value)}
                    placeholder="https://images.unsplash.com/... atau https://example.com/foto.jpg"
                    className="w-full px-4 py-2.5 text-xs border border-slate-200 rounded-full focus:outline-none focus:border-navy focus:ring-1 focus:ring-navy transition-all bg-white text-slate-700"
                  />
                  <p className="text-[10px] text-slate-400">{t('desc_internet_url')}</p>
                </div>
              )}

              {/* Caption / Alt Text Input */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-navy-dark">
                  {t('lbl_image_alt')} <span className="text-slate-400 font-normal">({t('desc_image_alt_help')})</span>
                </label>
                <input
                  type="text"
                  value={imageAltText}
                  onChange={e => setImageAltText(e.target.value)}
                  placeholder={t("ph_image_alt")}
                  className="w-full px-4 py-2.5 text-xs border border-slate-200 rounded-full focus:outline-none focus:border-navy focus:ring-1 focus:ring-navy transition-all bg-white text-slate-700"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-3 mt-4">
                <button
                  type="button"
                  onClick={() => setImageModalOpen(false)}
                  className="px-5 py-2 text-sm font-semibold rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  {t('btn_cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleInsertImage}
                  disabled={uploadingImage || (imageTab === 'upload' && !localImageFile) || (imageTab === 'url' && !webImageUrl.trim())}
                  className="px-5 py-2 text-sm font-semibold rounded-full bg-[#112a46] hover:bg-[#00162d] text-white flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm disabled:opacity-50"
                >
                  {uploadingImage ? (
                    <>
                      <svg className="animate-spin h-3.5 w-3.5 text-white mr-1.5" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                      </svg>
                      {t('btn_uploading_image')}
                    </>
                  ) : (
                    <>
                      <Icon name="check-circle-1" size={16} />
                      <span>{t('btn_insert_editor')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ── Modal Tambah Materi Baru ────────────────────────────────────────── */}
      {isAddContentModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto animate-fadeup p-6 sm:p-7 relative my-auto border border-slate-100">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl border border-sky-100 bg-sky-50 flex items-center justify-center text-sky-600 shrink-0">
                    <Icon name="plus" size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[#00162d] leading-tight">Tambah Materi Baru</h2>
                    <p className="text-xs text-slate-400 mt-0.5">Tambahkan item materi baru ke kelas kursus ini</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddContentModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer p-1"
                  aria-label="Tutup"
                >
                  <Icon name="xmark" size={16} />
                </button>
              </div>

              <form onSubmit={handleCreateContent} className="space-y-4">
                {/* Section selection */}
                {course.sections.length > 1 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Pilih Bab / Seksi
                    </label>
                    <select
                      value={targetSectionId ?? ''}
                      onChange={(e) => setTargetSectionId(Number(e.target.value))}
                      className="w-full px-4 py-2.5 text-sm border border-slate-200 rounded-xl bg-slate-50/50 text-slate-800 focus:outline-none focus:bg-white focus:border-navy focus:ring-2 focus:ring-navy/15 transition-all cursor-pointer"
                      required
                    >
                      {course.sections.map((sec) => (
                        <option key={sec.id} value={sec.id}>
                          {sec.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Content Type */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tipe Materi
                  </label>
                  <select
                    value={newContentType}
                    onChange={(e) => setNewContentType(e.target.value as Content['content_type'])}
                    className="w-full px-4 py-2.5 text-sm border border-slate-200 rounded-xl bg-slate-50/50 text-slate-800 focus:outline-none focus:bg-white focus:border-navy focus:ring-2 focus:ring-navy/15 transition-all cursor-pointer"
                  >
                    <option value="pdf_module">Modul Dokumen / PDF</option>
                    <option value="video_embed">Video Pembelajaran</option>
                    <option value="mcq_quiz">Kuis Pilihan Ganda</option>
                    <option value="essay_task">Tugas Esai Studi Kasus</option>
                    <option value="oral_video_task">Ujian Video Oral</option>
                    <option value="critical_thinking">Ujian Critical Thinking</option>
                    <option value="field_study">Training Course / Field Study</option>
                    <option value="essay_presentation">Essay Presentation</option>
                  </select>
                </div>

                {/* Content Title */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Judul Materi <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={newContentTitle}
                    onChange={(e) => setNewContentTitle(e.target.value)}
                    placeholder="Contoh: Modul 4: Evaluasi Lapangan"
                    className="w-full px-4 py-2.5 text-sm border border-slate-200 rounded-xl bg-slate-50/50 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-navy focus:ring-2 focus:ring-navy/15 transition-all"
                    required
                    autoFocus
                  />
                </div>

                {/* Instruction / Short description */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Instruksi / Keterangan Singkat (Opsional)
                  </label>
                  <textarea
                    value={newContentInstruction}
                    onChange={(e) => setNewContentInstruction(e.target.value)}
                    rows={3}
                    placeholder="Instruksi pengerjaan atau deskripsi materi bagi peserta..."
                    className="w-full px-4 py-3 text-sm border border-slate-200 rounded-xl bg-slate-50/50 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-navy focus:ring-2 focus:ring-navy/15 transition-all leading-relaxed resize-none"
                  />
                </div>

                {/* Actions */}
                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsAddContentModalOpen(false)}
                    className="btn btn-secondary btn-sm text-xs"
                    disabled={savingNewContent}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm text-xs flex items-center gap-1.5"
                    disabled={savingNewContent}
                  >
                    {savingNewContent ? (
                      <>
                        <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                        </svg>
                        <span>Menyimpan...</span>
                      </>
                    ) : (
                      <>
                        <Icon name="check-circle-1" size={14} />
                        <span>Tambahkan Materi</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* ── Modal Tambah Bab / Seksi Baru ───────────────────────────────────── */}
      {isAddSectionModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto animate-fadeup p-6 sm:p-7 relative my-auto border border-slate-100">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl border border-indigo-100 bg-indigo-50 flex items-center justify-center text-indigo-600 shrink-0">
                    <Icon name="book-1" size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[#00162d] leading-tight">Tambah Bab / Seksi Baru</h2>
                    <p className="text-xs text-slate-400 mt-0.5">Kelompokkan materi ke dalam bab baru</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddSectionModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer p-1"
                  aria-label="Tutup"
                >
                  <Icon name="xmark" size={16} />
                </button>
              </div>

              <form onSubmit={handleCreateSection} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Judul Bab / Seksi <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={newSectionTitle}
                    onChange={(e) => setNewSectionTitle(e.target.value)}
                    placeholder="Contoh: Bab 2: Praktikum & Ujian Lanjutan"
                    className="w-full px-4 py-2.5 text-sm border border-slate-200 rounded-xl bg-slate-50/50 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-navy focus:ring-2 focus:ring-navy/15 transition-all"
                    required
                    autoFocus
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsAddSectionModalOpen(false)}
                    className="btn btn-secondary btn-sm text-xs"
                    disabled={savingNewSection}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm text-xs flex items-center gap-1.5"
                    disabled={savingNewSection}
                  >
                    {savingNewSection ? (
                      <>
                        <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                        </svg>
                        <span>Menyimpan...</span>
                      </>
                    ) : (
                      <>
                        <Icon name="check-circle-1" size={14} />
                        <span>Simpan Bab</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}

// ─── Attachment Card Slot (Preset Categories) ─────────────────────────────────
function AttachmentCardSlot({
  category,
  label,
  description,
  icon,
  badgeText,
  badgeBg,
  badgeColor,
  attachment,
  uploading,
  onUpload,
  onDelete,
  onPreviewPdf,
}: {
  category: string;
  label: string;
  description: string;
  icon: string;
  badgeText: string;
  badgeBg: string;
  badgeColor: string;
  attachment?: ContentAttachment;
  uploading: boolean;
  onUpload: (file: File) => void;
  onDelete: (id: string) => void;
  onPreviewPdf: (url: string, title: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isPdf = attachment?.extension?.toLowerCase() === 'pdf' || attachment?.file_name.toLowerCase().endsWith('.pdf');
  const backendBase = (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api/v1')
    .replace(/\/api\/v1\/?$/, '')
    .replace(/\/api\/?$/, '');
  const downloadUrl = attachment ? `${backendBase}/storage/${attachment.file_path}` : '#';

  return (
    <div className={`rounded-2xl border p-3.5 sm:p-4 flex flex-col justify-between transition-all min-w-0 overflow-hidden ${attachment ? 'bg-white border-slate-200 shadow-sm' : 'bg-white/70 border-dashed border-slate-300 hover:border-slate-400'
      }`}>
      <div>
        <div className="flex items-center justify-between gap-1.5 flex-wrap mb-2">
          <span className={`text-[10px] font-extrabold uppercase tracking-wide px-2 py-0.5 rounded-full shrink-0 ${badgeBg} ${badgeColor}`}>
            {badgeText}
          </span>
          {attachment && (
            <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200 shrink-0">
              <Icon name="check-circle-1" size={11} /> Tersedia
            </span>
          )}
        </div>

        <h5 className="font-extrabold text-navy-dark text-sm flex items-center gap-1.5">
          <Icon name={icon} size={15} />
          {label}
        </h5>
        <p className="text-[11px] text-slate-500 mt-1 leading-snug">
          {description}
        </p>

        {attachment ? (
          <div className="mt-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-1 min-w-0 overflow-hidden">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-lg bg-navy text-white text-[9px] font-bold flex items-center justify-center uppercase shrink-0">
                {attachment.extension || 'file'}
              </span>
              <p className="text-xs font-bold text-navy-dark truncate min-w-0 flex-1" title={attachment.file_name}>
                {attachment.file_name}
              </p>
            </div>
            <p className="text-[10px] text-slate-400 pl-8 truncate">
              Ukuran: {attachment.file_size_formatted || '-'}
            </p>
          </div>
        ) : (
          <div className="mt-3 py-4 border border-dashed border-slate-200 rounded-xl bg-slate-50/50 flex flex-col items-center justify-center text-center px-3">
            <span className="text-slate-300 text-lg mb-1"><Icon name="cloud-upload" size={20} /></span>
            <p className="text-[11px] text-slate-400 font-medium">Belum ada berkas diunggah</p>
          </div>
        )}
      </div>

      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5 flex-wrap">
        <input
          type="file"
          ref={fileInputRef}
          accept=".pdf,.doc,.docx"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onUpload(file);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }
          }}
        />

        {attachment ? (
          <>
            <div className="flex items-center gap-1 shrink-0">
              <a
                href={downloadUrl}
                target="_blank"
                rel="noreferrer"
                download={attachment.file_name}
                className="px-2 py-1 bg-slate-100 hover:bg-navy hover:text-white rounded-lg text-[11px] font-semibold text-slate-700 flex items-center gap-1 transition-colors"
                title="Unduh berkas"
              >
                <Icon name="download" size={12} />
                <span>Unduh</span>
              </a>
              {isPdf && (
                <button
                  type="button"
                  onClick={() => onPreviewPdf(downloadUrl, attachment.title)}
                  className="p-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-600 transition-colors"
                  title="Lihat Pratinjau PDF"
                >
                  <Icon name="eye" size={13} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="px-2 py-1 hover:bg-slate-100 rounded-lg text-[11px] font-semibold text-navy transition-colors"
                title="Ganti berkas ini"
              >
                {uploading ? '...' : 'Ganti'}
              </button>
              <button
                type="button"
                onClick={() => onDelete(attachment.id)}
                disabled={uploading}
                className="p-1 hover:bg-rose-50 rounded-lg text-rose-500 transition-colors"
                title="Hapus berkas"
              >
                <Icon name="trash-1" size={13} />
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="w-full py-2 bg-white hover:bg-navy hover:text-white border border-slate-300 hover:border-navy text-navy rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm"
          >
            {uploading ? (
              <span className="flex items-center gap-1.5">
                <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" /></svg>
                Mengunggah...
              </span>
            ) : (
              <>
                <Icon name="upload-1" size={13} />
                <span>Pilih Berkas</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Quiz Manager ─────────────────────────────────────────────────────────────
function QuizManager({
  contentId, questions, loading, onRefresh,
  showAdd, setShowAdd, editingQ, setEditingQ
}: {
  contentId: number;
  questions: QuizQuestion[];
  loading: boolean;
  onRefresh: () => void;
  showAdd: boolean;
  setShowAdd: (v: boolean) => void;
  editingQ: QuizQuestion | null;
  setEditingQ: (q: QuizQuestion | null) => void;
}) {
  const t = useTranslations('AdminCourseContentPage');
  const [showImport, setShowImport] = useState(false);
  const [showBank, setShowBank] = useState(false);
  const totalWeight = questions.reduce((sum, q) => sum + (q.weight_score || 0), 0);

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="card">
        <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4">
          <div>
            <h3 className="font-bold text-navy-dark text-lg"><Icon name="pen-to-square" size={16} className="mr-1.5" />{t('title_mcq_manager')}</h3>
            <div className="flex items-center gap-2.5 text-xs text-slate-500 mt-1.5 flex-wrap">
              <span className="whitespace-nowrap">{questions.length} {t('lbl_questions_registered')}</span>
              <span>•</span>
              <span className={`inline-flex items-center gap-1 whitespace-nowrap font-bold px-2.5 py-0.5 rounded-full ${totalWeight === 100 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                {t('lbl_total_weight')} {totalWeight}/100 {t('lbl_points')} {totalWeight === 100 ? <Icon name="check-circle-1" size={14} /> : <Icon name="info" size={14} />}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap w-full xl:w-auto">
            <button type="button" onClick={() => setShowBank(true)}
              className="btn btn-secondary btn-sm flex items-center gap-1.5 flex-1 sm:flex-none justify-center border-indigo-200 text-indigo-700 hover:bg-indigo-50 whitespace-nowrap">
              <Icon name="books-2" size={16} />
              <span>Bank Soal</span>
            </button>
            <button type="button" onClick={() => setShowImport(true)}
              className="btn btn-secondary btn-sm flex items-center gap-1.5 flex-1 sm:flex-none justify-center whitespace-nowrap">
              <span><Icon name="download-1" size={16} /></span> {t('btn_import_questions')}
            </button>
            <button type="button" onClick={() => { setShowAdd(true); setEditingQ(null); }}
              className="btn btn-primary btn-sm flex items-center gap-1.5 flex-1 sm:flex-none justify-center whitespace-nowrap">
              <span><Icon name="plus" size={16} /></span> {t('btn_add_quiz')}
            </button>
          </div>
        </div>
      </div>

      {/* Bank Soal Modal */}
      {showBank && (
        <QuestionBankModal
          contentId={contentId}
          onClose={() => setShowBank(false)}
          onSuccess={() => {
            setShowBank(false);
            onRefresh();
          }}
        />
      )}

      {/* Import Modal */}
      {showImport && (
        <ImportQuestionsModal
          contentId={contentId}
          onClose={() => setShowImport(false)}
          onSuccess={() => {
            setShowImport(false);
            onRefresh();
          }}
        />
      )}

      {/* Add/Edit Question Form */}
      {(showAdd || editingQ) && (
        <QuestionForm
          contentId={contentId}
          question={editingQ}
          onSave={() => { setShowAdd(false); setEditingQ(null); onRefresh(); }}
          onCancel={() => { setShowAdd(false); setEditingQ(null); }}
        />
      )}

      {/* Questions List */}
      {loading ? (
        <div className="card text-center py-10 text-slate-400">{t('msg_loading_quiz')}</div>
      ) : questions.length === 0 ? (
        <div className="card text-center py-14 text-slate-400">
          <div className="text-5xl mb-3"><Icon name="envelope-1" size={48} /></div>
          <p className="text-sm">{t('empty_questions')}</p>
          <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowBank(true)}
              className="btn btn-secondary btn-sm text-xs border-indigo-200 text-indigo-700 hover:bg-indigo-50 inline-flex items-center gap-1.5"
            >
              <Icon name="books-2" size={15} />
              <span>Ambil dari Bank Soal</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {questions.map((q, qi) => (
            <QuestionCard
              key={q.id}
              question={q}
              index={qi}
              onEdit={() => { setEditingQ(q); setShowAdd(false); }}
              onDelete={async () => {
                const confirmed = await showConfirm(
                  'Hapus Pertanyaan?',
                  `${t('confirm_delete_question')} "${q.question_text.slice(0, 50)}..."?`,
                  'Ya, Hapus',
                  true
                );
                if (!confirmed) return;
                try {
                  await api.delete(`/admin/questions/${q.id}`);
                  showSuccess('Berhasil!', 'Pertanyaan kuis berhasil dihapus.');
                  onRefresh();
                } catch (err: unknown) {
                  const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
                  showError('Gagal!', msg ?? t('err_delete_quiz'));
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Question Card ────────────────────────────────────────────────────────────
function QuestionCard({ question, index, onEdit, onDelete }: {
  question: QuizQuestion;
  index: number;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations('AdminCourseContentPage');
  return (
    <div className="card flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <span className="w-8 h-8 flex-shrink-0 bg-navy text-white rounded-full flex items-center justify-center text-sm font-bold">
          {index + 1}
        </span>
        <div className="flex-1">
          <p className="font-semibold text-navy-dark text-sm">{question.question_text}</p>
          <p className="text-xs text-slate-400 mt-0.5">{t('lbl_weight')} {question.weight_score} {t('lbl_points')}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={onEdit} className="btn btn-sm btn-secondary"><Icon name="pencil-1" size={16} className="mr-1.5" />Edit</button>
          <button onClick={onDelete} className="btn btn-sm text-xs bg-red-100 text-red-700 hover:bg-red-200 rounded-xl px-3 py-1.5"><Icon name="trash-3" size={14} /></button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-1.5 ml-11">
        {question.options.map(opt => (
          <div key={opt.id}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm border
              ${opt.is_correct ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
            {opt.is_correct ? <Icon name="check-circle-1" size={16} /> : <Icon name="minus-circle" size={16} />} {opt.option_text}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Question Form ────────────────────────────────────────────────────────────
interface OptionForm { option_text: string; is_correct: boolean }

function QuestionForm({ contentId, question, onSave, onCancel }: {
  contentId: number;
  question: QuizQuestion | null;
  onSave: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('AdminCourseContentPage');
  const [questionText, setQText] = useState(question?.question_text ?? '');
  const [weightScore, setWeight] = useState(String(question?.weight_score ?? 25));
  const [options, setOptions] = useState<OptionForm[]>(
    question?.options.map(o => ({ option_text: o.option_text, is_correct: o.is_correct }))
    ?? [
      { option_text: '', is_correct: true },
      { option_text: '', is_correct: false },
      { option_text: '', is_correct: false },
      { option_text: '', is_correct: false },
    ]
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const setCorrect = (idx: number) => {
    setOptions(prev => prev.map((o, i) => ({ ...o, is_correct: i === idx })));
  };

  const updateOption = (idx: number, text: string) => {
    setOptions(prev => prev.map((o, i) => i === idx ? { ...o, option_text: text } : o));
  };

  const addOption = () => {
    if (options.length >= 6) return;
    setOptions(prev => [...prev, { option_text: '', is_correct: false }]);
  };

  const removeOption = (idx: number) => {
    if (options.length <= 2) return;
    setOptions(prev => {
      const next = prev.filter((_, i) => i !== idx);
      // Jika yang dihapus adalah jawaban benar, set index 0 sebagai benar
      const hasCorrect = next.some(o => o.is_correct);
      if (!hasCorrect) next[0].is_correct = true;
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!questionText.trim()) {
      const msg = t('err_question_empty');
      setError(msg);
      showWarning('Validasi Gagal', msg);
      return;
    }
    if (options.some(o => !o.option_text.trim())) {
      const msg = t('err_options_empty');
      setError(msg);
      showWarning('Validasi Gagal', msg);
      return;
    }
    const correctCount = options.filter(o => o.is_correct).length;
    if (correctCount !== 1) {
      const msg = t('err_select_one_correct');
      setError(msg);
      showWarning('Validasi Gagal', msg);
      return;
    }

    setSaving(true);
    const payload = {
      question_text: questionText,
      weight_score: Number(weightScore) || 25,
      options,
    };
    try {
      if (question) {
        await api.patch(`/admin/questions/${question.id}`, payload);
      } else {
        await api.post(`/admin/contents/${contentId}/questions`, payload);
      }
      onSave();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? t('err_save_quiz'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form noValidate onSubmit={handleSave} className="card border-2 border-navy/20 flex flex-col gap-5">
      <h3 className="font-bold text-navy-dark">{question ? <><Icon name="pencil-1" size={16} className="mr-1.5" />{t('title_edit_question')}</> : <><Icon name="plus" size={16} className="mr-1.5" />{t('title_add_question')}</>}</h3>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-2 rounded-xl">{error}</div>}

      {/* Question Text */}
      <div className="flex flex-col gap-2">
        <label className="text-sm font-bold text-navy-dark">{t('lbl_question_text')}</label>
        <textarea rows={3} value={questionText} onChange={e => setQText(e.target.value)}
          placeholder={t("ph_question_text")}
          className="form-input resize-none" />
      </div>

      {/* Weight Score */}
      <div className="flex flex-col gap-1.5 max-w-[200px]">
        <label className="text-sm font-bold text-navy-dark">{t('lbl_question_weight')}</label>
        <input type="number" value={weightScore} onChange={e => setWeight(e.target.value)}
          min={1} max={100} className="form-input" />
      </div>

      {/* Options */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <label className="text-sm font-bold text-navy-dark">{t('lbl_quiz_options')}</label>
          <button type="button" onClick={addOption} disabled={options.length >= 6}
            className="text-xs text-navy font-medium hover:underline disabled:text-slate-300">
            {t('btn_add_option')}
          </button>
        </div>
        <p className="text-xs text-slate-400 -mt-1">{t('desc_radio_correct')}</p>
        {options.map((opt, idx) => (
          <div key={idx} className={`flex items-center gap-3 p-3 rounded-xl border transition-colors
            ${opt.is_correct ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
            <button type="button" onClick={() => setCorrect(idx)}
              className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center
                ${opt.is_correct ? 'border-emerald-500 bg-emerald-500' : 'border-slate-300 hover:border-emerald-400'}`}>
              {opt.is_correct && <span className="w-2.5 h-2.5 rounded-full bg-white" />}
            </button>
            <input type="text" value={opt.option_text} onChange={e => updateOption(idx, e.target.value)}
              placeholder={`Opsi ${String.fromCharCode(65 + idx)}...`}
              className="flex-1 bg-transparent border-none outline-none text-sm text-navy-dark placeholder-slate-400" />
            <button type="button" onClick={() => removeOption(idx)}
              className="text-slate-300 hover:text-red-500 transition-colors text-lg flex-shrink-0">
              ×
            </button>
          </div>
        ))}
      </div>

      {/* Actions */}
      <div className="flex gap-3">
        <button type="submit" disabled={saving} className="btn btn-primary">
          {saving ? t('btn_saving') : question ? <><Icon name="floppy-disk-1" size={16} className="mr-1.5" />{t('btn_save_changes')}</> : <><Icon name="plus" size={16} className="mr-1.5" />{t('btn_add_quiz')}</>}
        </button>
        <button type="button" onClick={onCancel} className="btn btn-secondary">
          {t('btn_cancel')}
        </button>
      </div>
    </form>
  );
}

// ─── Import Questions Modal ───────────────────────────────────────────────────
function ImportQuestionsModal({
  contentId,
  onClose,
  onSuccess,
}: {
  contentId: number;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const t = useTranslations('AdminCourseContentPage');
  const [file, setFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file && !rawText.trim()) {
      const msg = t('err_no_quiz_file');
      setError(msg);
      showWarning('Validasi Gagal', msg);
      return;
    }

    setImporting(true);
    setError('');

    const formData = new FormData();
    if (file) {
      formData.append('file', file);
    }
    if (rawText.trim()) {
      formData.append('raw_text', rawText.trim());
    }
    formData.append('replace_existing', replaceExisting ? '1' : '0');

    try {
      const res = await api.post(`/admin/contents/${contentId}/questions/import`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      showSuccess('Berhasil!', `${res.data.message ?? t('succ_import_quiz')}`);
      onSuccess();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? t('err_import_quiz'));
    } finally {
      setImporting(false);
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-fadeup p-6 sm:p-7 relative my-auto border border-slate-100">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl border border-slate-200/90 bg-slate-50 flex items-center justify-center text-slate-500 shrink-0">
              <Icon name="rocket-5" size={18} />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#00162d] leading-tight">{t('title_import_mcq')}</h2>
              <p className="text-xs text-slate-400 mt-0.5">Unggah dokumen atau salin format teks soal otomatis</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer p-1"
            aria-label="Tutup"
          >
            <Icon name="xmark" size={16} />
          </button>
        </div>

        {error && (
          <div className="mb-4 bg-rose-50 border border-rose-200 text-rose-700 text-xs px-4 py-3 rounded-2xl leading-relaxed flex items-start gap-2.5">
            <Icon name="info" size={16} className="shrink-0 mt-0.5 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        <form noValidate onSubmit={handleImport} className="flex flex-col gap-4">
          {/* Format Guide */}
          <div className="bg-blue-50/80 border border-blue-200/80 rounded-2xl p-4 text-xs text-blue-900 leading-relaxed">
            <p className="font-bold flex items-center gap-1.5 mb-1.5 text-blue-800">
              <Icon name="bulb-2" size={16} className="text-blue-600" />
              <span>{t('title_supported_format')}</span>
            </p>
            <pre className="bg-white/90 p-3 rounded-xl font-mono text-[11px] text-slate-700 overflow-x-auto whitespace-pre border border-blue-100 shadow-xs">
              {t('fmt_example_quiz')}
            </pre>
            <p className="text-[10px] text-blue-600 mt-2 font-medium">
              {t('desc_auto_weight')}
            </p>
          </div>

          {/* Opsi 1: Upload File */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-navy-dark flex items-center gap-1.5">
              <Icon name="file-multiple" size={15} className="text-navy" />
              <span>{t('opt1_upload')}</span>
            </label>
            <input
              type="file"
              accept=".pdf,.txt,.json"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-navy/10 file:text-navy hover:file:bg-navy/20 cursor-pointer border border-slate-200 rounded-full p-2 w-full"
            />
            {file && (
              <p className="text-[11px] text-emerald-600 font-medium flex items-center gap-1.5 mt-0.5">
                <Icon name="check-circle-1" size={14} />
                <span>{t('lbl_quiz_file_selected')} {file.name} ({(file.size / 1024).toFixed(1)} KB)</span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div className="h-px bg-slate-200 flex-1" />
            <span className="text-xs text-slate-400 font-semibold uppercase">{t('lbl_or')}</span>
            <div className="h-px bg-slate-200 flex-1" />
          </div>

          {/* Opsi 2: Paste Raw Text */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-navy-dark flex items-center gap-1.5">
              <Icon name="pencil-1" size={15} className="text-navy" />
              <span>{t('opt2_paste')}</span>
            </label>
            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={t("ph_paste_quiz")}
              className="w-full px-4 py-3 font-mono text-xs leading-relaxed border border-slate-200 rounded-2xl focus:outline-none focus:border-navy focus:ring-1 focus:ring-navy transition-all bg-white text-slate-700 resize-y"
            />
          </div>

          {/* Checkbox Replace Existing */}
          <label className="flex items-center gap-3 p-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/50 hover:bg-slate-50 cursor-pointer text-xs text-navy-dark transition-colors">
            <input
              type="checkbox"
              checked={replaceExisting}
              onChange={(e) => setReplaceExisting(e.target.checked)}
              className="rounded text-navy focus:ring-navy h-4 w-4"
            />
            <span className="leading-snug">
              <strong>{t('opt_replace_existing')}</strong> ({t('desc_replace_existing')}).
            </span>
          </label>

          {/* Buttons */}
          <div className="flex items-center justify-end gap-3 mt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={importing}
              className="px-5 py-2 text-sm font-semibold rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              {t('btn_cancel')}
            </button>
            <button
              type="submit"
              disabled={importing}
              className="px-5 py-2 text-sm font-semibold rounded-full bg-[#112a46] hover:bg-[#00162d] text-white flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm disabled:opacity-50"
            >
              {importing ? (
                <>
                  <svg className="animate-spin h-4 w-4 text-white mr-1.5" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>
                  <span>{t('btn_processing_import')}</span>
                </>
              ) : (
                <>
                  <Icon name="rocket-5" size={16} />
                  <span>{t('btn_process_import')}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
    </ModalPortal>
  );
}

// ─── Question Bank Modal (Reuse Soal Lintas Kursus) ──────────────────────────
interface BankQuestionItem {
  id: number;
  content_id: number;
  question_text: string;
  weight_score: number;
  course_id: number | null;
  course_title: string;
  content_title: string;
  options: { id: number; option_text: string; is_correct: boolean }[];
}

function QuestionBankModal({
  contentId,
  onClose,
  onSuccess,
}: {
  contentId: number;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [bankQuestions, setBankQuestions] = useState<BankQuestionItem[]>([]);
  const [courses, setCourses] = useState<{ id: number; title: string }[]>([]);
  const [courseId, setCourseId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [autoBalance, setAutoBalance] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const fetchBank = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ exclude_content_id: String(contentId) });
      if (courseId) params.set('course_id', courseId);
      if (search.trim()) params.set('search', search.trim());
      const res = await api.get(`/admin/quiz-bank?${params.toString()}`);
      const d = res.data?.data;
      setBankQuestions(d?.questions ?? []);
      if (d?.courses && d.courses.length > 0) {
        setCourses(d.courses);
      }
    } catch {
      setBankQuestions([]);
    } finally {
      setLoading(false);
    }
  }, [contentId, courseId, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchBank();
    }, 250);
    return () => clearTimeout(timer);
  }, [fetchBank]);

  const toggleSelect = (qid: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(qid)) next.delete(qid);
      else next.add(qid);
      return next;
    });
  };

  const allVisibleSelected = bankQuestions.length > 0 && bankQuestions.every(q => selectedIds.has(q.id));
  const toggleSelectAllVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        bankQuestions.forEach(q => next.delete(q.id));
      } else {
        bankQuestions.forEach(q => next.add(q.id));
      }
      return next;
    });
  };

  const handleImportSelected = async () => {
    if (selectedIds.size === 0) {
      showWarning('Pilih Soal', 'Silakan centang minimal 1 soal dari Bank Soal.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post(`/admin/contents/${contentId}/questions/import-bank`, {
        question_ids: Array.from(selectedIds),
        auto_balance_weight: autoBalance,
      });
      showSuccess('Berhasil!', res.data?.message ?? `${selectedIds.size} soal berhasil disalin.`);
      onSuccess();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showError('Gagal Menyalin', msg ?? 'Gagal menyalin soal dari Bank Soal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
        <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-fadeup border border-slate-100">
          {/* Header */}
          <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl border border-indigo-100 bg-indigo-50 flex items-center justify-center text-indigo-600 shrink-0">
                <Icon name="books-2" size={20} />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[#00162d] leading-tight">
                  Ambil Soal dari Bank Soal
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pakai ulang soal dari kursus lain tanpa mengetik ulang
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer p-1"
              aria-label="Tutup"
            >
              <Icon name="xmark" size={16} />
            </button>
          </div>

          {/* Filters */}
          <div className="px-6 py-3.5 bg-slate-50/70 border-b border-slate-100 flex flex-col sm:flex-row gap-2.5 shrink-0">
            <div className="relative flex-1">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                <Icon name="search-1" size={14} />
              </span>
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cari isi pertanyaan..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-navy"
              />
            </div>
            <select
              value={courseId}
              onChange={e => setCourseId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white text-slate-700 focus:outline-none focus:border-navy sm:max-w-[260px]"
            >
              <option value="">Semua Sumber Kursus</option>
              {courses.map(c => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            {bankQuestions.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-navy shrink-0 cursor-pointer"
              >
                {allVisibleSelected ? 'Batal Pilih Semua' : `Pilih Semua (${bankQuestions.length})`}
              </button>
            )}
          </div>

          {/* Questions List */}
          <div className="flex-1 overflow-y-auto p-5 space-y-3">
            {loading ? (
              <div className="py-16 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                <svg className="animate-spin h-4 w-4 text-navy" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                </svg>
                <span>Memuat Bank Soal...</span>
              </div>
            ) : bankQuestions.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-xs">
                Tidak ada soal yang ditemukan untuk filter ini.
              </div>
            ) : (
              bankQuestions.map(q => {
                const checked = selectedIds.has(q.id);
                return (
                  <label
                    key={q.id}
                    className={`block p-4 rounded-2xl border transition-all cursor-pointer ${
                      checked
                        ? 'border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-400/30'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(q.id)}
                        className="mt-1 h-4 w-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {q.course_title}
                          </span>
                          <span className="text-[10px] text-slate-400 font-semibold">
                            Bobot: {q.weight_score} poin
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm font-semibold text-navy-dark leading-snug mb-2">
                          {q.question_text}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {q.options?.map(opt => (
                            <div
                              key={opt.id}
                              className={`text-[11px] px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                                opt.is_correct
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold'
                                  : 'bg-slate-50 border-slate-100 text-slate-600'
                              }`}
                            >
                              {opt.is_correct && <Icon name="check-circle-1" size={12} className="text-emerald-600 shrink-0" />}
                              <span className="truncate">{opt.option_text}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoBalance}
                onChange={e => setAutoBalance(e.target.checked)}
                className="rounded text-navy focus:ring-navy h-4 w-4"
              />
              <span>Sesuaikan bobot semua soal otomatis agar total = 100</span>
            </label>

            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="btn btn-secondary btn-sm text-xs"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleImportSelected}
                disabled={submitting || selectedIds.size === 0}
                className="btn btn-primary btn-sm text-xs flex items-center gap-1.5"
              >
                {submitting ? (
                  <>
                    <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                    </svg>
                    <span>Menyalin...</span>
                  </>
                ) : (
                  <>
                    <Icon name="check-circle-1" size={14} />
                    <span>Salin {selectedIds.size > 0 ? `${selectedIds.size} ` : ''}Soal Terpilih</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}


