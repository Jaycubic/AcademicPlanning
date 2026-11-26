// src/components/planning/reports/SufficiencyChart.jsx
import { Box, Text } from '@chakra-ui/react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';

function CustomTooltip({ active, payload, label }) {
  if (active && payload && payload.length) {
    return (
      <Box
        bg="white"
        p={3}
        borderRadius="8px"
        boxShadow="md"
        border="1px solid #E2E8F0"
        fontSize="xs"
      >
        <Text fontWeight="700" color="#1E293B" mb={1}>{label}</Text>
        {payload.map((entry) => (
          <Text key={entry.name} color={entry.color} fontWeight="500">
            {entry.name}: {entry.value}
          </Text>
        ))}
      </Box>
    );
  }
  return null;
}

export function SufficiencyChart({ rows = [], countRegularOnly = false }) {
  const chartData = rows.map((r) => ({
    department: r.department,
    Required: r.required,
    Strength: countRegularOnly ? (r.regular_strength ?? r.strength) : r.strength,
  }));

  if (chartData.length === 0) return null;

  return (
    <Box w="100%" h="380px" pt={2}>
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
          <Legend
            verticalAlign="top"
            align="right"
            iconType="circle"
            wrapperStyle={{ fontSize: '12px', paddingBottom: '10px' }}
          />
          <Bar dataKey="Required" fill="#F59E0B" radius={[0, 4, 4, 0]} barSize={12} />
          <Bar dataKey="Strength" fill="#3B82F6" radius={[0, 4, 4, 0]} barSize={12} />
        </BarChart>
      </ResponsiveContainer>
    </Box>
  );
}
