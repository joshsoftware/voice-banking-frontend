import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CustomerNotFoundError, customerExists, fetchAccountsForCustomer, fetchCustomerByPhone, mapMockBankCustomer } from '../mockBankApi'

describe('mockBankApi', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.stubGlobal('fetch', vi.fn())
  })

  it('maps mock-bank customer info onto the app customer shape', () => {
    expect(
      mapMockBankCustomer({
        createdDate: '2026-08-13T22:26:26.828579',
        customerId: 'CIF202602260038',
        dateOfBirth: '1995-01-14',
        email: 'sobiya.shaikh@gmail.com',
        kycStatus: 'VERIFIED',
        mobileNumber: '9322616376',
        name: 'Sobiya Shaikh',
        status: 'ACTIVE',
        updatedDate: '2026-08-13T22:26:26.828579',
      }),
    ).toEqual({
      customer_id: 'CIF202602260038',
      email: 'sobiya.shaikh@gmail.com',
      kyc_status: 'VERIFIED',
      created_at: '2026-08-13T22:26:26.828579',
      date_of_birth: '1995-01-14',
      mobile_number: '9322616376',
      name: 'Sobiya Shaikh',
      status: 'ACTIVE',
    })
  })

  it('looks up a customer by the last 10 digits of the phone number', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            createdDate: '2026-08-13T22:26:26.828579',
            customerId: 'CIF202602260038',
            dateOfBirth: '1995-01-14',
            email: 'sobiya.shaikh@gmail.com',
            kycStatus: 'VERIFIED',
            mobileNumber: '9322616376',
            name: 'Sobiya Shaikh',
            status: 'ACTIVE',
            updatedDate: '2026-08-13T22:26:26.828579',
          },
          message: 'Customer info fetched successfully',
          status: 'success',
          statusCode: 200,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await expect(fetchCustomerByPhone('919322616376')).resolves.toMatchObject({
      customer_id: 'CIF202602260038',
      name: 'Sobiya Shaikh',
      mobile_number: '9322616376',
    })

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/customers/info/phone-number'),
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          deviceId: 'false',
        },
        body: JSON.stringify({ mobileNumber: '9322616376' }),
      }),
    )
  })

  it('throws the backend message when the customer is missing', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Customer not found', status: 'error', statusCode: 404 }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const error = await fetchCustomerByPhone('9000000001').catch((err) => err)
    expect(error).toBeInstanceOf(CustomerNotFoundError)
    expect(error).toHaveProperty('message', 'Customer not found')
  })

  it('treats nested error.code 404 payloads as a missing customer', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'Customer not found',
            message: 'not found',
          },
          status: 'error',
          statusCode: 404,
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await expect(fetchCustomerByPhone('7073482367')).rejects.toBeInstanceOf(CustomerNotFoundError)
  })

  it('treats HTTP 200 bodies with nested customer-not-found errors as missing customers', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'Customer not found',
            message: 'not found',
          },
          status: 'error',
          statusCode: 404,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await expect(fetchCustomerByPhone('7073482367')).rejects.toBeInstanceOf(CustomerNotFoundError)
  })

  it('loads account ids from mock-bank so Python balance/transactions can be called', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            accountList: [
              { accountId: 'ACC202602260007', accountType: 'SAVINGS', status: 'ACTIVE' },
              { accountId: 'ACC202602260008', accountType: 'CURRENT', status: 'ACTIVE' },
            ],
          },
          message: 'Account list fetched successfully',
          status: 'success',
          statusCode: 200,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await expect(fetchAccountsForCustomer('CIF202602260005')).resolves.toEqual([
      { account_id: 'ACC202602260007', account_type: 'SAVINGS', customer_id: 'CIF202602260005' },
      { account_id: 'ACC202602260008', account_type: 'CURRENT', customer_id: 'CIF202602260005' },
    ])

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/accounts/list'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ customerId: 'CIF202602260005' }),
      }),
    )
  })

  it('treats the detail-free pre-login reply as an existing customer', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('{"statusCode":200,"data":{"exists":true}}'))
    await expect(customerExists('919322616376')).resolves.toBe(true)
  })

  it('reports an unregistered number', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('{"statusCode":404,"message":"Customer not found"}'))
    await expect(customerExists('9000000001')).resolves.toBe(false)
  })

  it('offers no registration when the server has sign-up switched off', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('{"statusCode":404,"signupAllowed":false}'))
    await expect(customerExists('9000000001')).rejects.toThrow('not registered')
  })
})
