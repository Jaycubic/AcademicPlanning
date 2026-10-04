// src/components/planning/reports/DeptBarChart.jsx
import { Box, Text } from '@chakra-ui/react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

/**
 * Custom Tooltip for DeptBarChart showing both Credits and Sections.
 */
function CustomTooltip({ active, payload }) {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <Box
        bg="white"
        p={3}
        borderRadius="8px"
        boxShadow="md"
        border="1px solid #E2E8F0"
        fontSize="xs"
      >
        <Text fontWeight="700" color="#1E293B" mb={1}>
          {data.department}
        </Text>
        <Text color="#2563EB">Credits: {data.credits}</Text>
        <Text color="#64748B">Sections: {data.sections}</Text>
        <Text color="#94A3B8">School: {data.school}</Text>
      </Box>
    );
  }
  return null;
}

export function DeptBarChart({ rows = [] }) {
  // Sort descending by credits, take top 13
  const chartData = [...rows]
    .sort((a, b) => b.credits - a.credits)
    .slice(0, 13);

  if (chartData.length === 0) {
    return null;
  }

  return (
    <Box w="100%" h="340px" pt={2}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          layout="vertical"
          data={chartData}
          margin={{ top: 5, right: 30, left: 40, bottom: 5 }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#F1F5F9" />
          <XAxis type="number" fontSize={11} stroke="#94A3B8" tickLine={false} />
          <YAxis
            type="category"
            dataKey="department"
            width={120}
            fontSize={11}
            stroke="#64748B"
            tickLine={false}
          />
          <Tooltip content={<CustomTooltip />} />
          <Bar dataKey="credits" fill="#3B82F6" radius={[0, 4, 4, 0]} barSize={16} />
        </BarChart>
      </ResponsiveContainer>
    </Box>
  );
}
