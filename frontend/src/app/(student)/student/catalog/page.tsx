"use client";

import Cookies from "js-cookie";
import Icon from "@/components/Icon";
import { useEffect, useState, useCallback, useMemo, Suspense } from "react";
import { useTranslations, useLocale } from "next-intl";
import { translateText } from "@/lib/translator";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import api from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { useCartStore } from "@/store/cartStore";
import type { Course } from "@/types";
import { showSuccess, showError, showWarning, Toast } from "@/lib/swal";

interface EnrollmentInfo {
  id: number;
  course_id: number;
  status: string;
  enrollment_type: string | null;
}

const LEVEL_STYLE: Record<string, { badge: string; card: string }> = {
  FND: {
    badge: "bg-emerald-100 text-emerald-700 border border-emerald-300",
    card: "from-emerald-500 to-emerald-600",
  },
  SPEC: {
    badge: "bg-navy/10 text-navy border border-navy/30",
    card: "from-navy to-navy-light",
  },
  EXE: {
    badge: "bg-indigo-100 text-indigo-800 border border-indigo-300",
    card: "from-indigo-600 to-navy",
  },
  NAT: {
    badge: "bg-amber-100 text-amber-800 border border-amber-300",
    card: "from-amber-500 to-amber-600",
  },
  SGL: {
    badge: "bg-purple-100 text-purple-800 border border-purple-300",
    card: "from-purple-500 to-purple-700",
  },
};

type TabCategory = "ALL" | "INT_CERT" | "NAT" | "SGL";

interface CertLevel {
  id: number;
  code: string;
  name: string;
  order_index: number;
}

function StudentCatalogContent() {
  const t = useTranslations("StudentCatalog");
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const autoEnrollSlug = searchParams?.get("enroll");
  const { isAuthenticated, user } = useAuthStore();
  const isEmailUnverified = Boolean(user && !user.email_verified_at);

  const [courses, setCourses] = useState<Course[]>([]);
  const [certLevels, setCertLevels] = useState<CertLevel[]>([]);
  const [enrollmentMap, setEnrollment] = useState<Map<number, EnrollmentInfo>>(
    new Map(),
  );
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState<number | null>(null);
  const [paying, setPaying] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<TabCategory>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const perPage = 9;

  const loadData = useCallback(() => {
    let mounted = true;
    setLoading(true);
    const token = Cookies.get("auth_token");
    const enrollPromise = token
      ? api.get("/enrollments").catch(() => ({ data: { data: [] } }))
      : Promise.resolve({ data: { data: [] } });

    Promise.all([
      api.get("/courses"),
      enrollPromise,
      api.get("/certification-levels"),
    ])
      .then(async ([courseRes, enrollRes, levelRes]) => {
        if (!mounted) return;
        let coursesData: Course[] = courseRes.data.data ?? [];
        let levelsData: CertLevel[] = levelRes.data.data ?? [];

        if (locale === "en") {
          levelsData = await Promise.all(
            levelsData.map(async (l: CertLevel) => ({
              ...l,
              name: await translateText(l.name, "en"),
            })),
          );

          coursesData = await Promise.all(
            coursesData.map(async (c: Course) => ({
              ...c,
              title: await translateText(c.title, "en"),
              description: await translateText(c.description, "en"),
              certification_level: c.certification_level
                ? {
                    ...c.certification_level,
                    name: await translateText(c.certification_level.name, "en"),
                  }
                : c.certification_level,
            })),
          );
        }

        if (!mounted) return;
        setCourses(coursesData);
        setCertLevels(levelsData);
        const myEnroll: {
          id: number;
          status: string;
          enrollment_type: string | null;
          course: { id: number };
        }[] = enrollRes?.data?.data ?? [];
        const map = new Map<number, EnrollmentInfo>();
        (Array.isArray(myEnroll) ? myEnroll : []).forEach((e) => {
          if (e.course?.id) {
            map.set(e.course.id, {
              id: e.id,
              course_id: e.course.id,
              status: e.status,
              enrollment_type: e.enrollment_type,
            });
          }
        });
        setEnrollment(map);
      })
      .catch((err) => {
        console.error("Failed to load catalog data:", err);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [locale]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ── Payment ─────────────────────────────────────────────────────────────────
  const handlePay = useCallback(
    async (enrollmentId: number) => {
      setPaying(enrollmentId);
      try {
        const res = await api.post("/payments/create-snap-token", {
          enrollment_id: enrollmentId,
        });

        if (res.data.data?.is_paid) {
          showSuccess("Pembayaran Terverifikasi", t("msg_pay_verified"));
          await loadData();
          return;
        }

        const snapToken = res.data.data?.snap_token;
        const redirectUrl = res.data.data?.redirect_url;

        const triggerSnap = () => {
          if (typeof window !== "undefined" && window.snap && snapToken) {
            window.snap.pay(snapToken, {
              onSuccess: async () => {
                await api
                  .post("/payments/verify-status", {
                    enrollment_id: enrollmentId,
                  })
                  .catch(() => {});
                showSuccess("Pembayaran Berhasil!", t("msg_pay_success"));
                loadData();
              },
              onPending: () => {
                showWarning("Menunggu Pembayaran", t("msg_pay_pending"));
                loadData();
              },
              onError: () => showError("Pembayaran Gagal", t("msg_pay_fail")),
              onClose: async () => {
                try {
                  const v = await api.post("/payments/verify-status", {
                    enrollment_id: enrollmentId,
                  });
                  if (v.data?.data?.is_active)
                    showSuccess("Pembayaran Terverifikasi", t("msg_pay_verified"));
                } catch {
                  /* ignore */
                }
                loadData();
              },
            });
          } else if (redirectUrl) {
            window.open(redirectUrl, "_blank");
          } else {
            let attempts = 0;
            const interval = setInterval(() => {
              attempts++;
              if (typeof window !== "undefined" && window.snap && snapToken) {
                clearInterval(interval);
                triggerSnap();
              } else if (attempts > 12) {
                clearInterval(interval);
                showError("Gagal Memuat Pembayaran", t("msg_pay_popup_fail"));
              }
            }, 200);
          }
        };

        triggerSnap();
      } catch (err: unknown) {
        const msg = (err as { response?: { data?: { message?: string } } })
          ?.response?.data?.message;
        showError("Gagal Memproses Pembayaran", msg ?? t("msg_pay_error"));
      } finally {
        setPaying(null);
      }
    },
    [loadData, t],
  );

  // ── Enroll ──────────────────────────────────────────────────────────────────
  const handleEnroll = useCallback(
    async (courseId: number, courseSlug: string) => {
      const token = Cookies.get("auth_token");
      if (!isAuthenticated && !token) {
        router.push(
          `/register?redirect=${encodeURIComponent("/student/dashboard?pay=" + courseSlug)}`,
        );
        return;
      }

      if (isEmailUnverified) {
        showWarning("Verifikasi Email", "Silakan verifikasi email Anda terlebih dahulu sebelum mendaftar atau mengakses materi kursus.");
        router.push("/student/dashboard");
        return;
      }

      setEnrolling(courseId);
      try {
        const res = await api.post("/enrollments", { course_id: courseId });
        const newEnroll = res.data.data;
        setEnrollment((prev) => {
          const next = new Map(prev);
          next.set(courseId, {
            id: newEnroll.id,
            course_id: courseId,
            status: newEnroll.status,
            enrollment_type: newEnroll.enrollment_type,
          });
          return next;
        });

        if (newEnroll.status === "active") {
          window.location.href = `/student/courses/${courseSlug}`;
          return;
        }
        if (newEnroll.status === "payment_pending" && newEnroll.id) {
          await handlePay(newEnroll.id);
        }
      } catch (err: unknown) {
        const msg = (err as { response?: { data?: { message?: string } } })
          ?.response?.data?.message;
        showError("Pendaftaran Gagal", msg ?? t("msg_enroll_fail"));
      } finally {
        setEnrolling(null);
      }
    },
    [isAuthenticated, router, handlePay, t, isEmailUnverified],
  );

  // ── Auto-enroll & Pop-up Pembayaran Otomatis Setelah Login/Registrasi ───────
  useEffect(() => {
    if (!autoEnrollSlug || loading || courses.length === 0) return;
    const token = Cookies.get("auth_token");
    if (!token && !isAuthenticated) return;

    const target = courses.find((c) => c.slug === autoEnrollSlug);
    if (!target) return;

    // Bersihkan parameter dari URL
    window.history.replaceState({}, "", "/student/catalog");

    const enrollInfo = enrollmentMap.get(target.id);
    if (enrollInfo?.status === "active") {
      router.push(`/student/courses/${target.slug}`);
    } else if (enrollInfo?.status === "payment_pending") {
      handlePay(enrollInfo.id);
    } else if (!enrollInfo) {
      handleEnroll(target.id, target.slug);
    }
  }, [
    autoEnrollSlug,
    loading,
    courses,
    enrollmentMap,
    isAuthenticated,
    handlePay,
    handleEnroll,
    router,
  ]);

  // ── Filter & Group ───────────────────────────────────────────────────────────
  const handleSearchChange = (val: string) => {
    setSearch(val);
    setCurrentPage(1);
  };
  const handleTabChange = (tab: TabCategory) => {
    setActiveTab(tab);
    setCurrentPage(1);
  };

  const searchFiltered = courses.filter(
    (c) =>
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      (c.description &&
        c.description.toLowerCase().includes(search.toLowerCase())),
  );

  const tabFiltered = searchFiltered.filter((c) => {
    const code = c.certification_level?.code;
    if (activeTab === "INT_CERT") return code === "FND" || code === "SPEC" || code === "EXE";
    if (activeTab === "NAT") return code === "NAT";
    if (activeTab === "SGL") return code === "SGL";
    return true;
  });

  const countAll = courses.length;
  const countIntCert = courses.filter((c) =>
    ["FND", "SPEC", "EXE"].includes(c.certification_level?.code ?? ""),
  ).length;
  const countNat = courses.filter(
    (c) => c.certification_level?.code === "NAT",
  ).length;
  const countSgl = courses.filter(
    (c) => c.certification_level?.code === "SGL",
  ).length;

  const countMap: Record<TabCategory, number> = {
    ALL: countAll,
    INT_CERT: countIntCert,
    NAT: countNat,
    SGL: countSgl,
  };

  const totalPages = Math.max(1, Math.ceil(tabFiltered.length / perPage));
  const startIndex = (currentPage - 1) * perPage;
  const paginatedCourses = tabFiltered.slice(startIndex, startIndex + perPage);

  const foundation = paginatedCourses.filter(
    (c) => c.certification_level?.code === "FND",
  );
  const specialization = paginatedCourses.filter(
    (c) => c.certification_level?.code === "SPEC",
  );
  const executive = paginatedCourses.filter(
    (c) => c.certification_level?.code === "EXE",
  );
  const national = paginatedCourses.filter(
    (c) => c.certification_level?.code === "NAT",
  );
  const singleMod = paginatedCourses.filter(
    (c) => c.certification_level?.code === "SGL",
  );

  const foundationCompleted = Array.from(enrollmentMap.values()).some(
    (e) =>
      e.status === "completed" &&
      courses.find((c) => c.id === e.course_id)?.certification_level?.code ===
        "FND",
  );

  // ── Dynamic tab labels from API ──────────────────────────────────────────────
  const intCertLabel = useMemo(() => {
    const fnd = certLevels.find((l) => l.code === "FND");
    const spec = certLevels.find((l) => l.code === "SPEC");
    return fnd && spec
      ? "International Certification Training Course"
      : (fnd?.name ?? spec?.name ?? "International Certification");
  }, [certLevels]);
  const natLabel = useMemo(
    () =>
      certLevels.find((l) => l.code === "NAT")?.name ??
      "National Training Course",
    [certLevels],
  );
  const sglLabel = useMemo(
    () =>
      certLevels.find((l) => l.code === "SGL")?.name ?? "Single Modul Course",
    [certLevels],
  );
  const fndLabel = useMemo(
    () => certLevels.find((l) => l.code === "FND")?.name ?? "Foundation Level",
    [certLevels],
  );
  const specLabel = useMemo(
    () =>
      certLevels.find((l) => l.code === "SPEC")?.name ?? "Specialization Level",
    [certLevels],
  );
  const exeLabel = useMemo(
    () =>
      certLevels.find((l) => l.code === "EXE")?.name ?? "Executive and Leaders",
    [certLevels],
  );

  const tabs = useMemo(() => {
    return [
      { id: "ALL" as TabCategory, label: t("tab_all"), icon: "star-fat" },
      {
        id: "INT_CERT" as TabCategory,
        label: t("tab_int"),
        icon: "graduation-cap-1",
      },
      { id: "NAT" as TabCategory, label: t("tab_nat"), icon: "flag-1" },
      { id: "SGL" as TabCategory, label: t("tab_sgl"), icon: "book-1" },
    ];
  }, [t]);

  return (
    <div className="animate-fadeup flex flex-col min-h-[calc(100vh-4rem)]">
      <div className="mb-8">
        <h1 className="text-2xl font-extrabold text-navy-dark">{t("title")}</h1>
        <p className="text-slate-500 text-sm mt-1">{t("subtitle")}</p>
      </div>

      {/* Search */}
      <div className="card mb-6">
        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
            <Icon name="search-1" size={18} />
          </span>
          <input
            type="text"
            placeholder={t("search_placeholder")}
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="form-input pl-10 w-full"
          />
        </div>
      </div>

      {/* Peringatan Belum Verifikasi */}
      {isEmailUnverified && (
        <div className="mb-6 p-4 rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/90 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 animate-fadeup">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Icon name="locked-1" size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-navy-dark">Verifikasi Email Diperlukan untuk Mengakses Silabus</h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200/70 text-amber-900 uppercase tracking-wider">Perhatian</span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Akun Anda belum terverifikasi (<span className="font-semibold text-navy">{user?.email}</span>). Silakan verifikasi email Anda terlebih dahulu untuk membuka akses silabus lengkap dan pendaftaran kursus.
              </p>
            </div>
          </div>
          <Link
            href="/student/dashboard"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white border border-amber-300 text-amber-900 hover:bg-amber-100/60 shadow-sm transition-all whitespace-nowrap self-end md:self-center"
          >
            Verifikasi di Dashboard
          </Link>
        </div>
      )}

      {/* Category Filter Tabs — dinamis dari API */}
      <div className="flex flex-wrap items-center gap-3 mb-8">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-catalog-${tab.id.toLowerCase()}`}
              onClick={() => handleTabChange(tab.id)}
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 cursor-pointer ${
                isActive
                  ? "bg-navy text-white shadow-md shadow-navy/20 scale-[1.02]"
                  : "bg-white text-slate-600 hover:text-navy hover:bg-slate-100 border border-slate-200 shadow-sm"
              }`}
            >
              <Icon name={tab.icon} size={16} />
              <span>{tab.label}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-bold transition-colors ${
                  isActive
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {countMap[tab.id]}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array(6)
            .fill(0)
            .map((_, i) => (
              <div key={i} className="card flex flex-col gap-4 animate-pulse">
                <div className="h-4 bg-slate-200 rounded w-1/3" />
                <div className="h-6 bg-slate-200 rounded w-3/4" />
                <div className="h-16 bg-slate-100 rounded" />
                <div className="h-10 bg-slate-200 rounded mt-auto" />
              </div>
            ))}
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between gap-10">
          <div className="flex flex-col gap-10">
            {/* International Certification — Foundation */}
            {foundation.length > 0 && (
              <section>
                <div className="flex items-center gap-3 mb-5">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                    <Icon name="graduation-cap-1" size={13} />
                    {intCertLabel} — {fndLabel}
                  </span>
                  <span className="text-slate-400 text-sm">
                    {t("info_foundation")}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {foundation.map((course) => (
                    <CourseCard
                      key={course.id}
                      course={course}
                      enrollment={enrollmentMap.get(course.id) ?? null}
                      isEnrolling={enrolling === course.id}
                      isPaying={
                        paying === (enrollmentMap.get(course.id)?.id ?? 0)
                      }
                      onEnroll={handleEnroll}
                      onPay={handlePay}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* International Certification — Specialization */}
            {specialization.length > 0 && (
              <section>
                <div className="flex items-center gap-3 mb-5">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border bg-navy/10 text-navy border-navy/30">
                    <Icon name="rocket-5" size={13} />
                    {intCertLabel} — {specLabel}
                  </span>
                  <span className="text-slate-400 text-sm">
                    {courses.filter(
                      (c) => c.certification_level?.code === "SPEC",
                    ).length}{" "}
                    {t("info_track_avail")}
                  </span>
                </div>
                {!foundationCompleted && (
                  <div className="mb-4 bg-amber-50 border border-amber-200 text-amber-800 text-sm p-4 rounded-lg flex gap-3 items-start">
                    <Icon
                      name="warning"
                      size={18}
                      className="text-amber-600 shrink-0 mt-0.5"
                    />
                    <p>
                      <em>{t("info_spec_warn")}</em>
                    </p>
                  </div>
                )}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {specialization.map((course) => (
                    <CourseCard
                      key={course.id}
                      course={course}
                      enrollment={enrollmentMap.get(course.id) ?? null}
                      isEnrolling={enrolling === course.id}
                      isPaying={
                        paying === (enrollmentMap.get(course.id)?.id ?? 0)
                      }
                      foundationCompleted={foundationCompleted}
                      onEnroll={handleEnroll}
                      onPay={handlePay}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* International Certification — Executive and Leaders */}
            {executive.length > 0 && (
              <section>
                <div className="flex items-center gap-3 mb-5">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border bg-indigo-50 text-indigo-800 border-indigo-200">
                    <Icon name="certificate-badge-1" size={13} />
                    {intCertLabel} — {exeLabel}
                  </span>
                  <span className="text-slate-400 text-sm">
                    {courses.filter((c) => c.certification_level?.code === "EXE").length}{" "}
                    {t("info_course_avail")}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {executive.map((course) => (
                    <CourseCard
                      key={course.id}
                      course={course}
                      enrollment={enrollmentMap.get(course.id) ?? null}
                      isEnrolling={enrolling === course.id}
                      isPaying={
                        paying === (enrollmentMap.get(course.id)?.id ?? 0)
                      }
                      onEnroll={handleEnroll}
                      onPay={handlePay}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* National Training Course */}
            {national.length > 0 && (
              <section>
                <div className="flex items-center gap-3 mb-5">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border bg-amber-50 text-amber-800 border-amber-200">
                    <Icon name="flag-1" size={13} />
                    {natLabel}
                  </span>
                  <span className="text-slate-400 text-sm">
                    {countNat} {t("info_course_avail")}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {national.map((course) => (
                    <CourseCard
                      key={course.id}
                      course={course}
                      enrollment={enrollmentMap.get(course.id) ?? null}
                      isEnrolling={enrolling === course.id}
                      isPaying={
                        paying === (enrollmentMap.get(course.id)?.id ?? 0)
                      }
                      onEnroll={handleEnroll}
                      onPay={handlePay}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Single Modul Course */}
            {singleMod.length > 0 && (
              <section>
                <div className="flex items-center gap-3 mb-5">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border bg-purple-50 text-purple-800 border-purple-200">
                    <Icon name="book-1" size={13} />
                    {sglLabel}
                  </span>
                  <span className="text-slate-400 text-sm">
                    {countSgl} {t("info_modul_avail")}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {singleMod.map((course) => (
                    <CourseCard
                      key={course.id}
                      course={course}
                      enrollment={enrollmentMap.get(course.id) ?? null}
                      isEnrolling={enrolling === course.id}
                      isPaying={
                        paying === (enrollmentMap.get(course.id)?.id ?? 0)
                      }
                      onEnroll={handleEnroll}
                      onPay={handlePay}
                    />
                  ))}
                </div>
              </section>
            )}

            {tabFiltered.length === 0 && (
              <div className="card py-16 text-center text-slate-400">
                <div className="text-4xl mb-4">
                  <Icon name="search-1" size={36} />
                </div>
                <p className="font-medium text-navy-dark">{t("empty_title")}</p>
                <p className="text-xs text-slate-400 mt-1">{t("empty_desc")}</p>
              </div>
            )}
          </div>

          {/* Pagination */}
          {tabFiltered.length > perPage && (
            <div className="card mt-auto sticky bottom-0 sm:bottom-4 z-20 shadow-lg shadow-navy/5 backdrop-blur-md bg-white/95 border border-slate-200/90 p-4 flex flex-col sm:flex-row items-center justify-between gap-4 rounded-2xl">
              <span className="text-sm text-slate-500">
                {t("paging_showing")}{" "}
                <strong className="text-navy-dark font-bold">
                  {startIndex + 1}
                </strong>{" "}
                –{" "}
                <strong className="text-navy-dark font-bold">
                  {Math.min(startIndex + perPage, tabFiltered.length)}
                </strong>{" "}
                {t("paging_from")}{" "}
                <strong className="text-navy-dark font-bold">
                  {tabFiltered.length}
                </strong>{" "}
                {t("paging_courses")}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  id="btn-catalog-prev"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="btn btn-secondary btn-sm text-xs px-3 py-1.5 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100"
                >
                  <Icon name="arrow-left" size={16} className="mr-1.5" />
                  {t("btn_prev")}
                </button>
                <div className="flex items-center gap-1">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                    (p) => (
                      <button
                        key={`cat-page-${p}`}
                        onClick={() => setCurrentPage(p)}
                        className={`w-8 h-8 rounded-lg text-xs font-semibold transition-all duration-200 cursor-pointer ${
                          currentPage === p
                            ? "bg-navy text-white shadow-sm"
                            : "text-slate-600 hover:bg-slate-100 hover:text-navy-dark"
                        }`}
                      >
                        {p}
                      </button>
                    ),
                  )}
                </div>
                <button
                  id="btn-catalog-next"
                  onClick={() =>
                    setCurrentPage((p) => Math.min(totalPages, p + 1))
                  }
                  disabled={currentPage >= totalPages}
                  className="btn btn-secondary btn-sm text-xs px-3 py-1.5 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100"
                >
                  {t("btn_next")}{" "}
                  <Icon name="arrow-right" size={14} className="ml-1.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function StudentCatalogPage() {
  const t = useTranslations("StudentCatalog");
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-slate-400">
          {t("desc_catalog")}...
        </div>
      }
    >
      <StudentCatalogContent />
    </Suspense>
  );
}

function CourseCard({
  course,
  enrollment,
  isPaying,
  foundationCompleted,
  onPay,
}: {
  course: Course;
  enrollment: EnrollmentInfo | null;
  isEnrolling?: boolean;
  isPaying: boolean;
  foundationCompleted?: boolean;
  onEnroll?: (id: number, slug: string) => void;
  onPay: (enrollmentId: number) => void;
}) {
  const t = useTranslations("StudentCatalog");
  const router = useRouter();
  const { addItem, isInCart } = useCartStore();
  const inCart = isInCart(course.id);
  const code = course.certification_level?.code ?? "SPEC";
  const style = LEVEL_STYLE[code] ?? LEVEL_STYLE["SPEC"];
  const isSpec = code === "SPEC";
  const accessBlocked =
    isSpec &&
    (enrollment?.status === "active" || enrollment?.status === "enrolled" || enrollment?.status === "in_progress") &&
    foundationCompleted === false;

  return (
    <div className="card transition-all duration-200 flex flex-col gap-4 hover:shadow-lg hover:-translate-y-0.5">
      <div
        className={`-mx-6 -mt-6 h-2 rounded-t-2xl bg-gradient-to-r ${style.card}`}
      />

      <div className="flex items-start justify-between gap-2 pt-1">
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${style.badge}`}
        >
          {course.certification_level?.name ?? code}
        </span>
        <span className="text-sm font-bold text-navy-dark">
          {course.price === 0
            ? t("lbl_free")
            : `Rp${Number(course.price).toLocaleString("id-ID")}`}
        </span>
      </div>

      <div className="flex-1">
        <h3 className="font-bold text-navy-dark text-base leading-snug">
          {course.title}
        </h3>
        {course.description && (
          <p className="text-slate-500 text-xs mt-2 line-clamp-2 leading-relaxed">
            {course.description}
          </p>
        )}
      </div>

      {/* CTA Button */}
      {!enrollment || enrollment.status === "cancelled" || enrollment.status === "payment_pending" ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            id={`cart-${course.id}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (inCart) {
                router.push('/student/cart');
                return;
              }
              addItem({
                courseId: course.id,
                slug: course.slug,
                title: course.title,
                price: Number(course.price) || 0,
                thumbnailUrl: course.thumbnail_url,
                levelCode: code,
                levelName: course.certification_level?.name,
              });
              Toast.fire({
                icon: 'success',
                title: 'Ditambahkan ke keranjang',
              });
            }}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border ${
              inCart
                ? 'bg-sky-50 text-sky-700 border-sky-300 hover:bg-sky-100'
                : 'bg-white text-slate-700 border-slate-200 hover:border-sky-300 hover:text-sky-600 hover:bg-slate-50'
            }`}
            title={inCart ? 'Lihat di Keranjang' : 'Tambah ke Keranjang'}
          >
            <Icon name={inCart ? 'check-circle-1' : 'cart'} size={14} className={inCart ? 'text-sky-600' : ''} />
            <span>{inCart ? 'Di Keranjang' : 'Keranjang'}</span>
          </button>

          <button
            type="button"
            id={`enroll-${course.id}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!inCart) {
                addItem({
                  courseId: course.id,
                  slug: course.slug,
                  title: course.title,
                  price: Number(course.price) || 0,
                  thumbnailUrl: course.thumbnail_url,
                  levelCode: code,
                  levelName: course.certification_level?.name,
                });
              }
              router.push('/student/cart');
            }}
            className="flex-1 py-2 px-3 rounded-xl text-xs font-bold bg-[#00162d] text-white hover:bg-[#0f2b48] flex items-center justify-center gap-1.5 transition-colors shadow-xs cursor-pointer"
          >
            <Icon name="rocket-5" size={14} />
            <span>Beli Sekarang</span>
          </button>
        </div>
      ) : enrollment.status === "completed" ? (
        <Link
          href={`/student/courses/${course.slug}`}
          id={`learn-${course.id}`}
          className="btn w-full text-sm font-semibold text-center bg-emerald-600 hover:bg-emerald-700 text-white"
        >
          <Icon name="check-circle-1" size={16} className="mr-1.5" />
          {t("btn_completed")}
        </Link>
      ) : (enrollment.status === "active" || enrollment.status === "enrolled" || enrollment.status === "in_progress") && accessBlocked ? (
        <button
          disabled
          className="btn w-full text-sm font-semibold text-center bg-amber-50 text-amber-700 border border-amber-300 cursor-not-allowed"
        >
          <Icon name="locked-1" size={16} className="mr-1.5" />
          {t("btn_finish_fnd")}
        </button>
      ) : (enrollment.status === "active" || enrollment.status === "enrolled" || enrollment.status === "in_progress") ? (
        <Link
          href={`/student/courses/${course.slug}`}
          id={`learn-${course.id}`}
          className="btn w-full text-sm font-semibold text-center btn-primary"
        >
          <Icon name="book-1" size={16} className="mr-1.5" />
          {t("btn_continue")}{" "}
          <Icon name="arrow-right" size={14} className="ml-1.5" />
        </Link>
      ) : enrollment.status === "pending_review" ? (
        <div className="btn w-full text-sm font-semibold text-center bg-amber-50 text-amber-700 border border-amber-200 cursor-default">
          <Icon name="hourglass" size={16} className="mr-1.5" />
          {t("btn_pending_review")}
        </div>
      ) : enrollment.status === "rejected" ? (
        <div className="btn w-full text-sm font-semibold text-center bg-red-50 text-red-600 border border-red-200 cursor-default">
          <Icon name="xmark-circle" size={16} className="mr-1.5" />
          {t("btn_rejected")}
        </div>
      ) : null}
    </div>
  );
}
