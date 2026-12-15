import ast
from pathlib import Path
import unittest


class StudioAccessTests(unittest.TestCase):
    def page(self, authorize, response, redirect=None):
        source = (Path(__file__).resolve().parents[1] / 'app.py').read_text()
        node = next(node for node in ast.parse(source).body
                    if isinstance(node, ast.FunctionDef) and node.name == 'planner_studio_page')
        node.decorator_list = []
        namespace = {'Request': object, 'admin_cookie_valid': authorize,
                     'studio_guest_valid': lambda request: False, 'FileResponse': response,
                     'RedirectResponse': redirect}
        exec(compile(ast.Module(body=[node], type_ignores=[]), 'studio-page', 'exec'), namespace)
        return namespace['planner_studio_page']

    def test_signed_in_admin_receives_the_separate_studio_page(self):
        calls = []
        request = object()

        def authorize(supplied_request):
            self.assertIs(supplied_request, request)
            calls.append('authorized')
            return True

        def response(path, **options):
            self.assertEqual(calls, ['authorized'])
            self.assertEqual(path, 'static/planner-studio.html')
            self.assertEqual(options['headers']['Cache-Control'], 'no-store')
            return path

        self.assertEqual(self.page(authorize, response)(request), 'static/planner-studio.html')

    def test_unauthorized_requests_cannot_receive_the_page(self):
        def authorize(request):
            return False

        def response(*args, **kwargs):
            self.fail('Private page served before authorization')

        def redirect(path, status_code):
            return path, status_code

        self.assertEqual(self.page(authorize, response, redirect)(object()),
                         ('/planner/studio/login', 303))


if __name__ == '__main__':
    unittest.main()
