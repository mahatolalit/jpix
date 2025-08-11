#!/usr/bin/env python3
"""
Backend API Testing Script
Tests all backend endpoints for the humanoid robot voice app
"""

import requests
import json
import os
from datetime import datetime
from dotenv import load_dotenv

# Load environment variables
load_dotenv('/app/frontend/.env')

# Get the backend URL from frontend environment
BACKEND_URL = os.environ.get('REACT_APP_BACKEND_URL')
if not BACKEND_URL:
    print("ERROR: REACT_APP_BACKEND_URL not found in frontend/.env")
    exit(1)

API_BASE = f"{BACKEND_URL}/api"

def test_root_endpoint():
    """Test GET /api/ endpoint"""
    print("\n=== Testing GET /api/ ===")
    try:
        response = requests.get(f"{API_BASE}/")
        print(f"Status Code: {response.status_code}")
        print(f"Response: {response.json()}")
        
        if response.status_code == 200:
            data = response.json()
            if data.get("message") == "Hello World":
                print("✅ Root endpoint working correctly")
                return True
            else:
                print("❌ Root endpoint returned unexpected message")
                return False
        else:
            print("❌ Root endpoint failed")
            return False
    except Exception as e:
        print(f"❌ Root endpoint error: {e}")
        return False

def test_status_post():
    """Test POST /api/status endpoint"""
    print("\n=== Testing POST /api/status ===")
    try:
        payload = {"client_name": "test_robot_client"}
        response = requests.post(f"{API_BASE}/status", json=payload)
        print(f"Status Code: {response.status_code}")
        print(f"Response: {response.json()}")
        
        if response.status_code == 200:
            data = response.json()
            if (data.get("client_name") == "test_robot_client" and 
                "id" in data and 
                "timestamp" in data):
                print("✅ Status POST working correctly")
                return True, data
            else:
                print("❌ Status POST returned incomplete data")
                return False, None
        else:
            print("❌ Status POST failed")
            return False, None
    except Exception as e:
        print(f"❌ Status POST error: {e}")
        return False, None

def test_status_get():
    """Test GET /api/status endpoint"""
    print("\n=== Testing GET /api/status ===")
    try:
        response = requests.get(f"{API_BASE}/status")
        print(f"Status Code: {response.status_code}")
        print(f"Response: {response.json()}")
        
        if response.status_code == 200:
            data = response.json()
            if isinstance(data, list):
                print(f"✅ Status GET working correctly - returned {len(data)} items")
                return True, data
            else:
                print("❌ Status GET should return an array")
                return False, None
        else:
            print("❌ Status GET failed")
            return False, None
    except Exception as e:
        print(f"❌ Status GET error: {e}")
        return False, None

def test_realtime_session():
    """Test POST /api/realtime/session endpoint (should return 400 without OPENAI_API_KEY)"""
    print("\n=== Testing POST /api/realtime/session ===")
    try:
        response = requests.post(f"{API_BASE}/realtime/session")
        print(f"Status Code: {response.status_code}")
        print(f"Response: {response.json()}")
        
        if response.status_code == 400:
            data = response.json()
            if (data.get("error") == "OPENAI_API_KEY missing" and 
                "detail" in data):
                print("✅ Realtime session correctly returns 400 without API key")
                return True
            else:
                print("❌ Realtime session returned unexpected error format")
                return False
        else:
            print("❌ Realtime session should return 400 without API key")
            return False
    except Exception as e:
        print(f"❌ Realtime session error: {e}")
        return False

def test_realtime_negotiate():
    """Test POST /api/realtime/negotiate endpoint (should return 400 without OPENAI_API_KEY)"""
    print("\n=== Testing POST /api/realtime/negotiate ===")
    try:
        headers = {"Content-Type": "application/sdp"}
        response = requests.post(f"{API_BASE}/realtime/negotiate", 
                               data="test", 
                               headers=headers)
        print(f"Status Code: {response.status_code}")
        print(f"Response: {response.json()}")
        
        if response.status_code == 400:
            data = response.json()
            if (data.get("error") == "OPENAI_API_KEY missing" and 
                "detail" in data):
                print("✅ Realtime negotiate correctly returns 400 without API key")
                return True
            else:
                print("❌ Realtime negotiate returned unexpected error format")
                return False
        else:
            print("❌ Realtime negotiate should return 400 without API key")
            return False
    except Exception as e:
        print(f"❌ Realtime negotiate error: {e}")
        return False

def main():
    """Run all backend tests"""
    print(f"Testing Backend API at: {API_BASE}")
    print("=" * 50)
    
    results = {}
    
    # Test basic endpoints
    results['root'] = test_root_endpoint()
    results['status_post'], posted_data = test_status_post()
    results['status_get'], status_list = test_status_get()
    
    # Verify the posted data appears in the list
    if results['status_post'] and results['status_get'] and posted_data:
        found_posted_item = False
        for item in status_list:
            if item.get('id') == posted_data.get('id'):
                found_posted_item = True
                break
        if found_posted_item:
            print("✅ Posted status item found in GET /api/status list")
        else:
            print("❌ Posted status item NOT found in GET /api/status list")
            results['status_get'] = False
    
    # Test realtime endpoints (should fail without API key)
    results['realtime_session'] = test_realtime_session()
    results['realtime_negotiate'] = test_realtime_negotiate()
    
    # Summary
    print("\n" + "=" * 50)
    print("BACKEND TEST SUMMARY:")
    print("=" * 50)
    
    all_passed = True
    for test_name, passed in results.items():
        status = "✅ PASS" if passed else "❌ FAIL"
        print(f"{test_name.upper()}: {status}")
        if not passed:
            all_passed = False
    
    print(f"\nOVERALL: {'✅ ALL TESTS PASSED' if all_passed else '❌ SOME TESTS FAILED'}")
    
    return all_passed

if __name__ == "__main__":
    main()