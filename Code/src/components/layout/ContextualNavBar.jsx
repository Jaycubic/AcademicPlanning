// src/components/layout/ContextualNavBar.jsx
import React, { useMemo } from 'react'
import { Link as RouterLink, useLocation } from 'react-router-dom'
import {
    Box,
    Flex,
    HStack,
    Text,
    Icon,
    useColorModeValue,
    Container,
} from '@chakra-ui/react'
import { NAVIGATION_DATA } from '../../constants/navigation'
import { authService } from '../../services/authService'

const ContextualNavBar = () => {
    const location = useLocation()
    const user = authService.getCurrentUser()
    const role = user?.role

    // Find the active group based on current URL
    const activeGroup = useMemo(() => {
        return NAVIGATION_DATA.find(item => {
            if (item.type === 'group') {
                return item.children.some(child => location.pathname === child.href)
            }
            return false
        })
    }, [location.pathname])

    // Filter children based on user role
    const visibleChildren = useMemo(() => {
        if (!activeGroup || !role) return []
        return activeGroup.children.filter(child => child.roles.includes(role))
    }, [activeGroup, role])

    if (!activeGroup || visibleChildren.length === 0) return null

    return (
        <Container maxW="container.xl" pt={2} px={4} mb={2}>
            <Flex
                bg={useColorModeValue('whiteAlpha.800', 'gray.800')}
                boxShadow="sm"
                borderRadius="full"
                px={2}
                py={1.5}
                align="center"
                justify="center"
                border="1px solid"
                borderColor={useColorModeValue('gray.100', 'gray.700')}
                backdropFilter="blur(12px)"
                bgGradient={useColorModeValue(
                    'linear(to-r, whiteAlpha.900, whiteAlpha.800)',
                    'linear(to-r, gray.800, gray.700)'
                )}
            >
                <HStack spacing={2} overflowX="auto" sx={{ '&::-webkit-scrollbar': { display: 'none' } }}>
                    {visibleChildren.map((child) => {
                        const isActive = location.pathname === child.href
                        return (
                            <Box
                                key={child.name}
                                as={RouterLink}
                                to={child.href}
                                position="relative"
                                py={2}
                                px={4}
                                borderRadius="full"
                                transition="all 0.3s cubic-bezier(0.4, 0, 0.2, 1)"
                                bgGradient={isActive ? useColorModeValue(
                                    'linear(to-r, blue.500, blue.400)',
                                    'linear(to-r, purple.600, pink.400)'
                                ) : 'transparent'}
                                _hover={!isActive ? {
                                    bg: useColorModeValue('gray.50', 'whiteAlpha.100'),
                                    transform: 'translateY(-1px)'
                                } : {}}
                            >
                                <HStack spacing={2}>
                                    <Icon
                                        as={child.icon}
                                        boxSize={4}
                                        color={isActive ? 'white' : 'gray.500'}
                                        transition="color 0.2s"
                                    />
                                    <Text
                                        fontSize="sm"
                                        fontWeight={isActive ? 'bold' : 'medium'}
                                        color={isActive ? 'white' : 'gray.600'}
                                        whiteSpace="nowrap"
                                        transition="color 0.2s"
                                    >
                                        {child.name}
                                    </Text>
                                </HStack>
                            </Box>
                        )
                    })}
                </HStack>
            </Flex>
        </Container>
    )
}

export default ContextualNavBar
