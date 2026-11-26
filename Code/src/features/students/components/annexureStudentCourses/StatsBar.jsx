// src/components/annexureStudentCourses/StatsBar.jsx
import React, { useEffect, useState } from 'react';
import { SimpleGrid, useToast } from '@chakra-ui/react';
import {
  BuildingOffice2Icon, UserGroupIcon, BookOpenIcon, MapPinIcon, RectangleStackIcon,
} from '@heroicons/react/24/outline';
import StatBreakdownCard from './StatBreakdownCard';
import { STAT_ACCENTS } from '../../../../components/annexureStudentCourses/constants';
import { annexureStudentCoursesService } from '../../../../services/annexureStudentCoursesService';

const creditsFormatter = (v) => `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 })}`;

export default function StatsBar({ filters, refreshKey }) {
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const toast = useToast();

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      try {
        const result = await annexureStudentCoursesService.getStats(filters);
        if (!cancelled) setStats(result);
      } catch (error) {
        if (!cancelled) {
          toast({ title: 'Could not load statistics', description: error.message, status: 'error', duration: 4000 });
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(filters), refreshKey]);

  const totals = stats?.totals || {};

  const byDepartment = (stats?.studentsByDepartment || []).map(r => ({
    label: r.department || '(Blank)', value: r.studentCount,
  }));
  const byCourse = (stats?.classSizeByCourse || []).map(r => ({
    label: r.courseTitle || r.courseCode || '(Blank)', sublabel: r.courseCode, value: r.classSize,
  }));
  const byArea = (stats?.studentsByArea || []).map(r => ({
    label: r.area || '(Blank)', value: r.studentCount,
  }));
  const byBatch = (stats?.studentsByBatch || []).map(r => ({
    label: r.batch || '(Blank)', value: r.studentCount,
  }));

  return (
    <SimpleGrid columns={{ base: 1, sm: 2, lg: 5 }} spacing={3} mb={4} alignItems="stretch">
      <StatBreakdownCard
        icon={BuildingOffice2Icon}
        accent={STAT_ACCENTS.department}
        title="Students by Department"
        primaryValue={totals.totalDepartments ?? '—'}
        primaryCaption={`${(totals.totalStudents ?? 0).toLocaleString()} students total`}
        breakdown={byDepartment}
        isLoading={isLoading}
      />
      <StatBreakdownCard
        icon={UserGroupIcon}
        accent={STAT_ACCENTS.classSize}
        title="Class Size by Course"
        primaryValue={totals.totalCourses ?? '—'}
        primaryCaption="unique courses allocated"
        breakdown={byCourse}
        isLoading={isLoading}
      />
      <StatBreakdownCard
        icon={BookOpenIcon}
        accent={STAT_ACCENTS.coreCredits}
        title="Core Credits"
        primaryValue={stats ? creditsFormatter(stats.coreCredits?.totalCredits || 0) : '—'}
        primaryCaption={`across ${(stats?.coreCredits?.recordCount ?? 0).toLocaleString()} core enrollments · attribute = "Core"`}
        breakdown={[]}
        emptyLabel="Total credit hours for attribute = Core only"
        isLoading={isLoading}
      />
      <StatBreakdownCard
        icon={MapPinIcon}
        accent={STAT_ACCENTS.area}
        title="Students by Area"
        primaryValue={totals.totalAreas ?? '—'}
        primaryCaption="areas of study represented"
        breakdown={byArea}
        isLoading={isLoading}
      />
      <StatBreakdownCard
        icon={RectangleStackIcon}
        accent={STAT_ACCENTS.batch}
        title="Students by Batch"
        primaryValue={totals.totalBatches ?? '—'}
        primaryCaption="batches represented"
        breakdown={byBatch}
        isLoading={isLoading}
      />
    </SimpleGrid>
  );
}
