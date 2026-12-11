import ast
from pathlib import Path
import unittest


class StudioAccessTests(unittest.TestCase):
    def page(self, authorize, response):
        source = (Path(__file__).resolve().parents[1] / 'app.py').read_text()
        node = next(node for node in ast.parse(source).body
                    if isinstance(node, ast.FunctionDef) and node.name == 'planner_studio_page')
        node.decorator_list = []
        namespace = {'Request': object, 'require_admin': authorize, 'FileResponse': response}
        exec(compile(ast.Module(body=[node], type_ignores=[]), 'studio-page', 'exec'), namespace)
        return namespace['planner_studio_page']

    def test_signed_in_admin_receives_the_separate_studio_page(self):
        calls = []
        request = object()

        def authorize(key, supplied_request):
            self.assertIs(supplied_request, request)
            calls.append('authorized')

        def response(path, **options):
            self.assertEqual(calls, ['authorized'])
            self.assertEqual(path, 'static/planner-studio.html')
            self.assertEqual(options['headers']['Cache-Control'], 'no-store')
            return path

        self.assertEqual(self.page(authorize, response)(request), 'static/planner-studio.html')

    def test_unauthorized_requests_cannot_receive_the_page(self):
        def authorize(key, request):
            raise PermissionError('Admin login required')

        def response(*args, **kwargs):
            self.fail('Private page served before authorization')

        with self.assertRaises(PermissionError):
            self.page(authorize, response)(object())


if __name__ == '__main__':
    unittest.main()
