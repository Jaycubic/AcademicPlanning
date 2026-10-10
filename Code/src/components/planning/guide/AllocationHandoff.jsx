// src/components/planning/guide/AllocationHandoff.jsx
import React from 'react';
import {
  Button,
  Alert,
  AlertIcon,
  Box,
  Text,
  HStack,
} from '@chakra-ui/react';
import { ArrowRightIcon, SparklesIcon } from '@heroicons/react/24/outline';
import { useNavigate } from 'react-router-dom';
import { useStartContext } from '../../../hooks/planning/useStartContext';
import { authService } from '../../../services/authService';

export function AllocationHandoff({ variant = 'header' }) {
  const navigate = useNavigate();
  const user = authService.getCurrentUser();
  const isPlanner = ['admin', 'Faculty', 'user', 'AdminLite'].includes(user?.role);
  const isAdmin = user?.role === 'admin';

  const { suggested, isLoading } = useStartContext();

  if (!isPlanner) return null;

  if (variant === 'header') {
    return (
      <Button
        variant="outline"
        colorScheme="blue"
        size="sm"
        rightIcon={<ArrowRightIcon className="h-4 w-4" />}
        onClick={() => navigate('/planning/console')}
      >
        Continue to Academic Planning
      </Button>
    );
  }

  if (variant === 'banner') {
    // Show only if newest year has no cycle and user is admin
    if (isLoading || !suggested || !isAdmin) return null;

    const ay = suggested.annexure_academic_year || suggested.academic_year;

    return (
      <Alert
        status="info"
        variant="left-accent"
        borderRadius="10px"
        py={3}
        px={4}
        my={3}
        bg="#EFF6FF"
        borderColor="#3B82F6"
      >
        <AlertIcon boxSize="18px" color="#2563EB" />
        <Box flex="1">
          <Text fontSize="sm" color="#1E3A8A">
            Course allocation for <strong>{ay}</strong> is ready — the next step is to start academic planning.
          </Text>
        </Box>
        <Button
          colorScheme="blue"
          size="sm"
          leftIcon={<SparklesIcon className="h-4 w-4" />}
          onClick={() => navigate('/planning/console?start=1')}
        >
          Start Academic Planning
        </Button>
      </Alert>
    );
  }

  return null;
}
